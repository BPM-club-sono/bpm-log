"""Quelle référence d'un loueur correspond à un type du plan, et avec quelle confiance.

Règles écrites, sans statistique ni IA, et sans base : « sûr » (même code de pièce, même
nom, ou référence déjà liée au modèle retenu), « probable » (nom proche, ou code cité parmi
les équivalents). Rien d'autre n'est proposé. Seul un « sûr » se présélectionne.

Un code ne compte que s'il désigne la pièce : un accessoire qui le cite (housse, embase,
« manchon pour… ») n'est pas proposé pour autant.
"""

import re
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from enum import StrEnum

from app.services.recherche import normaliser


class Confiance(StrEnum):
    SUR = "sur"
    PROBABLE = "probable"


class Motif(StrEnum):
    # Du plus fort au plus faible : c'est aussi l'ordre d'affichage.
    MODELE = "modele"
    CODE = "code"
    NOM = "nom"
    PROCHE = "proche"
    EQUIVALENT = "equivalent"


_ORDRE_MOTIF = {m: i for i, m in enumerate(Motif)}


@dataclass(frozen=True)
class Declinaison:
    id: int
    code: str
    libelle: str
    retiree: bool = False


@dataclass(frozen=True)
class Article:
    id: int
    fournisseur_id: int
    nom: str
    marque: str | None = None
    description: str | None = None
    infos: str | None = None
    retire: bool = False
    declinaisons: tuple[Declinaison, ...] = ()


@dataclass(frozen=True)
class Proposition:
    article_id: int
    declinaison_id: int | None
    confiance: Confiance
    motif: Motif


#: « M29S-L100 », « H30D-C003 », « H30D-200 » (sans lettre : une longueur). La série est
#: comparée en entier : M29S et TPM29S sont deux références.
_CODE = re.compile(r"\b([a-z]{1,4}\d{2}[a-z]{0,2})-([lc]?)(\d{3})\b")
_SERIE = re.compile(r"\b[a-z]{1,4}\d{2}[a-z]{0,2}\b")
_LETTRE_PIECE = re.compile(r"\bangle\b.*?\bc(\d{3})\b")
_LONGUEUR = re.compile(r"\blongueur (\d+)(?:[.,](\d{1,2}))? ?m\b")
_EQUIVALENTS = "references equivalentes"
_MOT = re.compile(r"[a-z0-9]+")
_VIDES = frozenset("a au de des du en et la le les ou pour avec noir noire alu blanc".split())
#: Part de mots communs (coefficient de Dice) à partir de laquelle un nom est « proche ».
_SEUIL_PROCHE = 0.6
_MAX_PROCHES = 5
#: Au singulier ; le pluriel est retiré avant de comparer.
_ACCESSOIRES = frozenset(
    "adaptateur attache bouchon book cache cale capot chariot clip collier corner crochet "
    "elingue embase etrier fixation flight gaine goupille housse insert jeu kit lot manchon "
    "paire pied plaque protection rack sac semelle set support".split()
)
#: Ce qui suit est livré avec la pièce : « angle … avec manchons » reste un angle.
_AJOUTS = re.compile(r"\bavec\b|\bsans\b|\bpour\b|[(,+]")
_POUR = re.compile(r"\bpour\b")

Code = tuple[str, str]


def codes(texte: str) -> set[Code]:
    """(série, pièce) écrits en toutes lettres : `M29S-L100` → `("m29s", "l100")`."""
    return {(m[1], f"{m[2] or 'l'}{m[3]}") for m in _CODE.finditer(normaliser(texte))}


def _accessoire(nom: str) -> bool:
    tete = _AJOUTS.split(normaliser(nom), maxsplit=1)[0]
    return any(mot.removesuffix("s") in _ACCESSOIRES for mot in _MOT.findall(tete))


def _codes_designation(nom: str) -> set[Code]:
    """Codes d'un nom d'article, écrits ou décrits (« M29S Angle 2D C203 noir »). Ce qui
    suit « pour » désigne à quoi il sert, pas ce qu'il est."""
    n = _POUR.split(normaliser(nom), maxsplit=1)[0]
    trouves = codes(n)
    if m := _LONGUEUR.search(n):
        piece = f"l{int(m[1]) * 100 + int((m[2] or '0').ljust(2, '0')):03d}"
    elif m := _LETTRE_PIECE.search(n):
        piece = f"c{m[1]}"
    else:
        return trouves
    return trouves | {(s, piece) for s in _SERIE.findall(n[: m.end()]) if s != piece}


def codes_equivalents(*textes: str | None) -> set[Code]:
    """Codes cités sous « Références équivalentes » : la ligne du titre, puis les suivantes
    tant qu'elles portent un code."""
    trouves: set[Code] = set()
    for texte in textes:
        dedans = False
        for ligne in (texte or "").split("\n"):
            n = normaliser(ligne)
            if _EQUIVALENTS in n:
                dedans = True
                trouves |= codes(n.split(_EQUIVALENTS, 1)[1])
            elif dedans:
                lus = codes(n)
                dedans = bool(lus)
                trouves |= lus
    return trouves


def _sans_marque(nom: str, marque: str) -> str:
    return nom[len(marque) + 1 :] if marque and nom.startswith(f"{marque} ") else nom


def _mots(texte: str, marque: str) -> tuple[frozenset[str], frozenset[str]]:
    """(mots qui comptent, nombres) d'un nom, marque retirée."""
    reste = set(_MOT.findall(texte)) - set(_MOT.findall(marque))
    return frozenset(reste - _VIDES), frozenset(re.findall(r"\d+", " ".join(sorted(reste))))


def _couleur(texte: str) -> int:
    """Le plan ne dit pas la couleur : à égalité, noir avant alu."""
    mots = set(_MOT.findall(normaliser(texte)))
    if mots & {"noir", "noire"}:
        return 0
    return 2 if "alu" in mots else 1


class Comparateur:
    """Le catalogue rangé une fois, puis interrogé pour chaque type du plan."""

    def __init__(self, articles: Iterable[Article]) -> None:
        """L'ordre reçu départage les égalités (fournisseur favori d'abord)."""
        self._rang: dict[int, int] = {}
        self._couleurs: dict[tuple[int, int | None], int] = {}
        self._par_code: dict[Code, list[tuple[int, int | None]]] = defaultdict(list)
        self._par_equivalent: dict[Code, list[int]] = defaultdict(list)
        self._par_nom: dict[str, list[int]] = defaultdict(list)
        self._par_mot: dict[str, list[int]] = defaultdict(list)
        self._articles: dict[int, Article] = {}
        #: Marque, nombre de mots qui comptent et nombres du nom.
        self._noms: dict[int, tuple[str, int, frozenset[str]]] = {}
        for rang, a in enumerate(x for x in articles if not x.retire):
            self._articles[a.id] = a
            self._rang[a.id] = rang
            self._couleurs[a.id, None] = _couleur(a.nom)
            nom, marque = normaliser(a.nom), normaliser(a.marque or "")
            nu = _sans_marque(nom, marque)
            for variante in {nom, nu, f"{marque} {nu}".strip()}:
                self._par_nom[variante].append(a.id)
            mots, nombres = _mots(nom, marque)
            self._noms[a.id] = (marque, len(mots), nombres)
            for mot in mots:
                self._par_mot[mot].append(a.id)
            vivantes = [d for d in a.declinaisons if not d.retiree]
            accessoire = _accessoire(a.nom)
            par_declinaison: set[Code] = set()
            for d in vivantes:
                self._couleurs[a.id, d.id] = _couleur(f"{a.nom} {d.libelle}")
                for code in set() if accessoire else codes(d.code):
                    self._par_code[code].append((a.id, d.id))
                    par_declinaison.add(code)
                # Un code hors de la forme des ponts, repris tel quel par le plan.
                if not codes(d.code):
                    self._par_nom[normaliser(d.code)].append(a.id)
            if accessoire:
                continue
            for code in _codes_designation(a.nom) - par_declinaison:
                self._par_code[code].append((a.id, None))
            for code in codes_equivalents(a.description, a.infos):
                self._par_equivalent[code].append(a.id)

    def proposer(
        self, nom: str, lies: Iterable[tuple[int, int | None]] = ()
    ) -> list[Proposition]:
        """`lies` : (article, déclinaison) déjà liés au modèle du Parc retenu."""
        trouves: dict[tuple[int, int | None], Motif] = {}

        def noter(cle: tuple[int, int | None], motif: Motif) -> None:
            if cle not in trouves or _ORDRE_MOTIF[motif] < _ORDRE_MOTIF[trouves[cle]]:
                trouves[cle] = motif

        n = normaliser(nom)
        du_plan = codes(n)
        for code in du_plan:
            for cle in self._par_code.get(code, []):
                noter(cle, Motif.CODE)
        for article_id in self._par_nom.get(n, []):
            noter((article_id, None), Motif.NOM)
        for article_id, declinaison_id in lies:
            article = self._articles.get(article_id)
            if article is None:
                continue
            if declinaison_id is None:
                # La fiche entière est liée : la pièce reconnue dans ses longueurs suffit.
                reconnues = [c for c in trouves if c[0] == article_id]
                for cle in reconnues or [(article_id, None)]:
                    noter(cle, Motif.MODELE)
            elif any(d.id == declinaison_id and not d.retiree for d in article.declinaisons):
                noter((article_id, declinaison_id), Motif.MODELE)

        connus = {article_id for article_id, _ in trouves}
        if du_plan:
            # Un code se compare en entier : « proche » d'un code n'a pas de sens.
            for code in du_plan:
                for article_id in self._par_equivalent.get(code, []):
                    if article_id not in connus:
                        noter((article_id, None), Motif.EQUIVALENT)
        else:
            for article_id in self._proches(n, connus):
                noter((article_id, None), Motif.PROCHE)

        def ordre(item: tuple[tuple[int, int | None], Motif]):
            cle, motif = item
            sur = motif not in (Motif.PROCHE, Motif.EQUIVALENT)
            return (
                not sur,
                motif is not Motif.MODELE,
                # La déclinaison désigne la pièce à coup sûr : avant un code lu dans un nom.
                motif is Motif.CODE and cle[1] is None,
                self._couleurs.get(cle, 1),
                _ORDRE_MOTIF[motif],
                self._rang[cle[0]],
                cle[1] or 0,
            )

        return [
            Proposition(
                article_id,
                declinaison_id,
                Confiance.PROBABLE
                if motif in (Motif.PROCHE, Motif.EQUIVALENT)
                else Confiance.SUR,
                motif,
            )
            for (article_id, declinaison_id), motif in sorted(trouves.items(), key=ordre)
        ]

    def _proches(self, nom: str, connus: set[int]) -> list[int]:
        # Un plan peut avoir des centaines de types, et chacun partager un mot avec tout le
        # catalogue : on compte les mots communs sans relire le nom d'aucun article.
        du_plan = set(_MOT.findall(nom)) - _VIDES
        communs: Counter[int] = Counter()
        for mot in du_plan:
            communs.update(self._par_mot.get(mot, ()))
        en_lettres: set[int] = set()
        for mot in du_plan:
            if not mot.isdigit():
                en_lettres.update(self._par_mot.get(mot, ()))
        par_marque: dict[str, tuple[int, frozenset[str]]] = {}
        notes = []
        for article_id in en_lettres - connus:
            marque, autres, autres_nombres = self._noms[article_id]
            if marque not in par_marque:
                mots, nombres = _mots(nom, marque)
                par_marque[marque] = len(mots), nombres
            total, nombres = par_marque[marque]
            note = 2 * communs[article_id] / (total + autres)
            # « Atomic 3000 » n'est pas « Atomic 300 ».
            if note >= _SEUIL_PROCHE and nombres == autres_nombres:
                notes.append((-note, self._rang[article_id], article_id))
        return [article_id for *_, article_id in sorted(notes)[:_MAX_PROCHES]]
