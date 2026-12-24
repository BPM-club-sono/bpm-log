"""Lecteur du site d'Impact Événement (WordPress)."""

import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from urllib.parse import urlsplit

from bs4 import BeautifulSoup, NavigableString, Tag
from bs4.element import PreformattedString

from app.services.catalogue.base import (
    DeclinaisonLue,
    EntreePlan,
    FicheLue,
    FormeInattendue,
    Temoin,
)

_SITE = "https://impact-even.com"
_NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}

_NOMBRE = r"\d{1,3}(?:[  ]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?"
_PUCE = re.compile(r"^[\s•·*-]+")

# « Poids : 5,83 kg (sans manchons) » ; des accessoires comptés à part ne le changent pas.
_POIDS = re.compile(
    rf"(?P<n>{_NOMBRE})\s*kg(?:\s*\([^()+]*\))?"
    rf"(?:\s*\+\s*(?:{_NOMBRE})\s*kg\s+d[’']\s*accessoires?)?",
    re.IGNORECASE,
)
_DIMENSIONS = re.compile(
    r"Dimensions(?:\s+(?:extérieures|hors[ -]tout)|\s*\(hors[ -]tout\))?\s*:\s*"
    rf"(?:(?P<k1>[LlPH])\s*)?(?P<n1>{_NOMBRE})\s*[x×]\s*"
    rf"(?:(?P<k2>[LlPH])\s*)?(?P<n2>{_NOMBRE})\s*[x×]\s*"
    rf"(?:(?P<k3>[LlPH])\s*)?(?P<n3>{_NOMBRE})\s*(?P<unite>mm|cm|m)"
    r"(?:\s*\([^()]*\))?",
    re.IGNORECASE,
)
_EN_CM = {"mm": 0.1, "cm": 1.0, "m": 100.0}
_AXES = {"L": "longueur", "l": "largeur", "p": "largeur", "h": "hauteur"}

_LINEAIRE = re.compile(
    rf"linéaire\s+(?:de\s+)?(?P<longueur>(?:{_NOMBRE})\s*m)\s+[–—-]\s+"
    r"(?P<code>[A-Z0-9]+(?:-[A-Z0-9]+)+)",
    re.IGNORECASE,
)
_LONGUEURS = re.compile(
    rf"Longueurs disponibles\s*:\s*(?P<liste>(?:{_NOMBRE})(?:\s*m)?"
    rf"(?:\s*[—–/-]\s*(?:{_NOMBRE})(?:\s*m)?)+)\s*(?:mètres?|m)?(?![\w,.])",
    re.IGNORECASE,
)


def _nombre(texte: str) -> float:
    return float(re.sub(r"[  ]", "", texte).replace(",", "."))


def _ligne(texte: str) -> str:
    return " ".join(texte.split())


def _texte(noeud: Tag | None) -> str | None:
    """Texte d'un bloc, un saut de ligne par <br> ou paragraphe."""
    if noeud is None:
        return None
    for inutile in noeud.find_all(["script", "style", "noscript", "img"]):
        inutile.decompose()
    # Commentaires, CDATA… : des chaînes pour bs4, pas du texte de la page.
    for chaine in list(noeud.find_all(string=lambda s: isinstance(s, PreformattedString))):
        chaine.extract()
    # Les retours à la ligne du source ne veulent rien dire.
    for chaine in list(noeud.find_all(string=True)):
        chaine.replace_with(NavigableString(str(chaine).replace("\n", " ")))
    for br in noeud.find_all("br"):
        br.replace_with("\n")
    for bloc in noeud.find_all(["p", "li", "div", "h2", "h3", "h4", "tr"]):
        bloc.insert_before("\n")
        bloc.append("\n")
    lignes = (_ligne(ligne) for ligne in noeud.get_text().split("\n"))
    return "\n".join(ligne for ligne in lignes if ligne) or None


def _court(noeud: Tag | None, maximum: int) -> str | None:
    return (_ligne(noeud.get_text())[:maximum] or None) if noeud else None


def _lignes(texte: str | None) -> list[str]:
    return [_PUCE.sub("", ligne) for ligne in (texte or "").split("\n")]


def _poids(infos: str | None, nom: str) -> float | None:
    """« Poids : » seul, ou suivi du nom de l'objet (« Poids praticable 1 m : »). Un poids au
    mètre, avec flight, ou donné deux fois différemment n'est pas celui de l'objet."""
    premier_mot = re.escape(nom.split()[0])
    etiquette = re.compile(rf"Poids(?:\s+net|\s+{premier_mot}\b[^:]*)?\s*:\s*", re.IGNORECASE)
    lus: set[float | None] = set()
    for ligne in _lignes(infos):
        if not ligne.lower().startswith("poids"):
            continue
        debut = etiquette.match(ligne)
        valeur = _POIDS.fullmatch(ligne[debut.end() :]) if debut else None
        lus.add(_nombre(valeur["n"]) if valeur else None)
    poids = lus.pop() if len(lus) == 1 else None
    return poids if poids is not None and 0 < poids < 100_000 else None


def _dimensions(infos: str | None) -> dict[str, float]:
    lues = []
    for ligne in _lignes(infos):
        if not ligne.lower().startswith("dimensions"):
            continue
        m = _DIMENSIONS.fullmatch(ligne)
        if m is None:
            return {}
        lettres = [m["k1"], m["k2"], m["k3"]]
        if any(lettres):
            # « L » majuscule = longueur, « l » minuscule = largeur.
            axes = [_AXES.get(k if k in ("L", "l") else (k or "").lower()) for k in lettres]
        else:
            axes = ["longueur", "largeur", "hauteur"]
        if set(axes) != {"longueur", "largeur", "hauteur"}:
            return {}
        facteur = _EN_CM[m["unite"].lower()]
        valeurs = [round(_nombre(m[f"n{i}"]) * facteur, 1) for i in (1, 2, 3)]
        if not all(0 < v < 1_000_000 for v in valeurs):
            return {}
        lues.append(dict(zip(axes, valeurs, strict=True)))
    return lues[0] if lues and all(d == lues[0] for d in lues) else {}


def _declinaisons(description: str | None, base: str) -> tuple[DeclinaisonLue, ...]:
    trouvees: dict[str, DeclinaisonLue] = {}
    for ligne in _lignes(description):
        if m := _LINEAIRE.fullmatch(ligne):
            code = m["code"].upper()[:60]
            trouvees[code] = DeclinaisonLue(code, _ligne(m["longueur"])[:120])
    # Câbles : pas de code sur le site. On en forme un sur l'adresse de la fiche ; l'identifiant
    # WordPress, lui, change quand une fiche est recréée.
    if m := _LONGUEURS.search(" ".join((description or "").split("\n"))):
        for brut in re.findall(_NOMBRE, m["liste"]):
            longueur = f"{_nombre(brut):g}".replace(".", ",")
            code = f"{base[:50].upper()}-{longueur}M"
            trouvees[code] = DeclinaisonLue(code, f"{longueur} m", forme=True)
    return tuple(trouvees.values())


def _slug(page: BeautifulSoup) -> str:
    canonique = page.select_one('link[rel="canonical"]')
    chemin = urlsplit(canonique.get("href", "")).path if canonique else ""
    return chemin.rstrip("/").rsplit("/", 1)[-1]


def _racine_xml(xml: str) -> ET.Element:
    # Un plan de site n'a pas de DTD ; la refuser écarte les bombes d'entités.
    if "<!DOCTYPE" in xml:
        raise FormeInattendue("Plan de site illisible.")
    try:
        return ET.fromstring(xml.encode())
    except ET.ParseError as exc:
        raise FormeInattendue("Plan de site illisible.") from exc


def _date(texte: str | None) -> datetime | None:
    try:
        date = datetime.fromisoformat((texte or "").strip())
    except ValueError:
        return None
    return date if date.tzinfo else date.replace(tzinfo=UTC)


class LecteurImpact:
    cle = "impact"
    nom = "Impact"
    hotes = frozenset({"impact-even.com"})
    index_url = f"{_SITE}/sitemap_index.xml"
    temoins = tuple(
        Temoin(f"{_SITE}/produits/{slug}/", ("marque", "sous_titre", "rubrique", *champs))
        for slug, champs in (
            ("angle-m29s-c201-alu", ("description", "infos", "poids", "dimensions")),
            ("poutres-tpm29s-alu", ("description", "infos", "declinaisons")),
            ("cable-powerlock", ("description", "infos", "declinaisons")),
            ("midi-5-2d", ("description", "infos", "poids", "dimensions")),
            ("mac-aura-xb", ("description", "infos", "poids", "dimensions")),
            ("color-strike-m", ("description", "infos", "poids", "dimensions")),
            ("kara-ii", ("description", "infos", "poids", "dimensions")),
            ("praticable-100-x-100", ("description", "infos", "poids")),
            ("embase-acier-carree-450-kg", ("description", "infos", "poids", "dimensions")),
            ("barre-de-couplage-080m", ("description", "infos", "poids", "dimensions")),
        )
    )

    def plans_produits(self, xml: str) -> list[str]:
        adresses = (n.text or "" for n in _racine_xml(xml).findall("s:sitemap/s:loc", _NS))
        return [
            a.strip()
            for a in adresses
            if re.fullmatch(r"products-sitemap\d*\.xml", a.strip().rsplit("/", 1)[-1])
        ]

    def lire_plan(self, xml: str) -> list[EntreePlan]:
        entrees = []
        for noeud in _racine_xml(xml).findall("s:url", _NS):
            url = (noeud.findtext("s:loc", "", _NS) or "").strip()
            morceaux = urlsplit(url)
            # La première entrée est la page de liste `/produits/`, pas un produit.
            if (
                morceaux.scheme != "https"
                or morceaux.hostname not in self.hotes
                or len(url) > 500
                or not re.fullmatch(r"/produits/[^/]+/", morceaux.path)
            ):
                continue
            entrees.append(EntreePlan(url, _date(noeud.findtext("s:lastmod", None, _NS))))
        return entrees

    def lire_fiche(self, html: str) -> FicheLue:
        page = BeautifulSoup(html, "html.parser")
        classes = page.body.get("class", []) if page.body else []
        ref = next((c[7:] for c in classes if re.fullmatch(r"postid-\d{1,30}", c)), None)
        nom = _court(page.select_one(".p-main-title h1"), 300)
        if ref is None or nom is None:
            raise FormeInattendue("Fiche sans identifiant ou sans nom.")

        description = _texte(page.select_one(".p-desc .p-content-desc"))
        infos = _texte(page.select_one(".p-content-infos-utiles"))
        rubrique = [
            _ligne(a.get_text())
            for a in page.select('.breadcrumbs a[href*="/les-produits/"]')
            if urlsplit(a["href"]).path != "/les-produits/" or urlsplit(a["href"]).fragment
        ]
        declinaisons = _declinaisons(description, _slug(page) or ref)
        # Une seule pièce : sur une fiche à plusieurs, on ne saurait pas laquelle est décrite.
        unique = len(declinaisons) < 2
        return FicheLue(
            ref_externe=ref,
            nom=nom,
            marque=_court(page.select_one(".p-main-title span a"), 120),
            sous_titre=_court(page.select_one(".p-sub-desc"), 300),
            description=description,
            infos=infos,
            rubrique=" › ".join(rubrique)[:300] or None,
            poids=_poids(infos, nom) if unique else None,
            declinaisons=declinaisons,
            **(_dimensions(infos) if unique else {}),
        )
