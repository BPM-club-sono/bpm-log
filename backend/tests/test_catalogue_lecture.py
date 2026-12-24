"""Lecture d'une page, client réseau et contrôle quotidien, sans base de données."""

import pytest
from site_factice import SITE, SiteFactice, fiche, url

from app.services.catalogue import LECTEURS, controle
from app.services.catalogue.base import FormeInattendue
from app.services.catalogue.reseau import AGENT, Client, ErreurLecture, SiteInjoignable

LECTEUR = LECTEURS["impact"]


def lire(infos: str = "", description: str = "rien", nom: str = "Poutre Fictive"):
    return LECTEUR.lire_fiche(fiche(nom=nom, infos=infos, description=description))


def test_fiche_complete():
    lue = LECTEUR.lire_fiche(fiche())
    assert (lue.ref_externe, lue.nom, lue.marque, lue.sous_titre) == (
        "101",
        "Poutre Fictive",
        "Marque Test",
        "pièce inventée",
    )
    assert lue.description == "• Alliage imaginaire\n• Couleur : aucune"
    assert lue.rubrique == "Structures › Série d’essai"
    assert (lue.poids, lue.longueur, lue.largeur, lue.hauteur) == (5.83, 50.0, 40.0, 28.7)
    assert lue.declinaisons == ()


@pytest.mark.parametrize(
    ("infos", "attendu"),
    [
        ("• Poids : 5,83 kg (sans manchons)", 5.83),
        ("Poids : 450,00 kg", 450.0),
        ("Poids : 1 000 kg", 1000.0),
        ("Poids : 6,50 kg + 1,00 kg d’accessoires", 6.5),
        ("Poids poutre 1 m x 1 m : 21,00 kg", 21.0),
        ("Poids ≈ 0,35 kg / mètre", None),
        ("Poids : 0,35 kg/mètre", None),
        ("Poids avec flight-case : 40 kg", None),
        ("Poids : 8 à 12 kg", None),
        ("Poids : 5 kg<br />Poids : 7 kg", None),
        ("Poids : NC", None),
    ],
)
def test_poids(infos, attendu):
    assert lire(infos).poids == attendu


@pytest.mark.parametrize(
    ("infos", "attendu"),
    [
        ("Dimensions : L 302 x P 200 x H 360 mm", (30.2, 20.0, 36.0)),
        ("Dimensions (hors tout) : H 55 x L 1000 x l 398 mm", (100.0, 39.8, 5.5)),
        ("Dimensions : 2 x 1 x 0,5 m", (200.0, 100.0, 50.0)),
        ("Dimensions : L 100 x H 50 mm", (None, None, None)),
        ("Dimensions : Ø 48 x 3 mm", (None, None, None)),
        ("Dimensions du plateau : 1 x 1 x 1 m", (None, None, None)),
        ("Dimensions : L 1 x L 2 x H 3 m", (None, None, None)),
    ],
)
def test_dimensions(infos, attendu):
    lue = lire(infos)
    assert (lue.longueur, lue.largeur, lue.hauteur) == attendu


def test_declinaisons_de_lineaires():
    lue = lire(
        description="Éléments :</p><p>• linéaire de 0,50 m – TST29-L050<br />"
        "• linéaire de 1,00 m – TST29-L100<br />• diamètre de 2,00 m"
    )
    assert [(d.code, d.libelle) for d in lue.declinaisons] == [
        ("TST29-L050", "0,50 m"),
        ("TST29-L100", "1,00 m"),
    ]


def test_declinaisons_de_cables():
    """Sans code sur le site : formé sur l'adresse de la fiche, pas sur le nom."""
    description = "<strong>Longueurs disponibles :</strong></p><p>05 — 10 — 20 mètres"
    lue = lire(description=description, nom="Câble inventé")
    autre = lire(description=description, nom="Câble renommé")
    assert [(d.code, d.libelle) for d in lue.declinaisons] == [
        ("X-5M", "5 m"),
        ("X-10M", "10 m"),
        ("X-20M", "20 m"),
    ]
    assert lue.declinaisons == autre.declinaisons


def test_commentaires_ignores():
    lue = lire(
        "<!-- wp:paragraph --><!--[if gte mso 9]> xml <![endif]-->Poids : 5 kg",
        "<!-- ancien prix 12 -->Texte<![CDATA[caché]]>",
    )
    assert (lue.infos, lue.description, lue.poids) == ("Poids : 5 kg", "Texte", 5.0)


def test_plusieurs_pieces_ni_poids_ni_cotes():
    lue = lire(
        "Poids : 2 kg<br />Dimensions : 1 x 1 x 1 m",
        "Longueurs disponibles : 05 — 10 mètres",
    )
    assert (lue.poids, lue.longueur) == (None, None)


def test_fiche_sans_nom():
    with pytest.raises(FormeInattendue):
        LECTEUR.lire_fiche(fiche(nom=None))


def test_plan_du_site():
    xml = (
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"<url><loc>{SITE}/produits/</loc></url>"
        "<url><loc>https://ailleurs.example/produits/x/</loc></url>"
        f"<url><loc>{url('a')}</loc><lastmod>2026-03-01T10:00:00+00:00</lastmod></url></urlset>"
    )
    [entree] = LECTEUR.lire_plan(xml)
    assert entree.url == url("a") and entree.modifie_le.year == 2026
    for illisible in ("<html>", "<!DOCTYPE x><urlset/>"):
        with pytest.raises(FormeInattendue):
            LECTEUR.lire_plan(illisible)


# --- Réseau -----------------------------------------------------------------


@pytest.mark.parametrize(
    "adresse",
    [
        "http://impact-even.com/produits/a/",
        "https://ailleurs.example/",
        "https://impact-even.com:8443/",
    ],
)
async def test_adresse_refusee(adresse):
    site = SiteFactice()
    async with site.client(LECTEUR.hotes) as client:
        with pytest.raises(ErreurLecture):
            await client.lire(adresse)
    assert site.demandes == []


async def test_redirection_hors_du_site_refusee():
    import httpx

    demandes = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        demandes.append((str(requete.url), requete.headers["user-agent"]))
        return httpx.Response(302, headers={"location": "https://ailleurs.example/"})

    async with Client(LECTEUR.hotes, httpx.MockTransport(repondre), intervalle=0) as client:
        with pytest.raises(ErreurLecture):
            await client.lire(url("a"))
    assert demandes == [(url("a"), AGENT)]


async def test_nouvel_essai_puis_abandon():
    site = SiteFactice()
    site.en_panne = True
    async with site.client(LECTEUR.hotes) as client:
        with pytest.raises(SiteInjoignable):
            await client.lire(url("a"))
    assert len(site.demandes) == 3


@pytest.mark.parametrize("cible", ["https://[tordue/", "https://impact-even.com:99999/"])
async def test_adresse_tordue_est_une_erreur_de_lecture(cible):
    import httpx

    def repondre(_requete):
        return httpx.Response(302, headers={"location": cible})

    async with Client(LECTEUR.hotes, httpx.MockTransport(repondre), intervalle=0) as client:
        with pytest.raises(ErreurLecture):
            await client.lire(url("a"))


async def test_taille_bornee():
    site = SiteFactice({"a": ("2026-01-01", "x" * 100)})
    async with Client(LECTEUR.hotes, site, intervalle=0, taille_max=50) as client:
        with pytest.raises(ErreurLecture):
            await client.lire(url("a"))


# --- Contrôle quotidien -----------------------------------------------------


def _site_temoins() -> SiteFactice:
    infos = "Poids : 2 kg<br />Dimensions : L 1 x P 1 x H 1 m"
    # Une seule pièce : la même page porte alors poids, cotes et déclinaison.
    description = "• linéaire de 0,50 m – TST29-L050"
    site = SiteFactice()
    for i, temoin in enumerate(LECTEUR.temoins):
        site.pages[temoin.url] = fiche(i + 1, infos=infos, description=description)
    return site


async def _controler(site: SiteFactice, monkeypatch) -> tuple[int, list[str]]:
    monkeypatch.setattr(controle, "PRODUITS_MINIMUM", 1)
    site.produits.setdefault("a", ("2026-01-01T00:00:00+00:00", fiche()))
    async with site.client(LECTEUR.hotes) as client:
        return await controle.controler(LECTEUR, client)


async def test_controle_tout_va_bien(monkeypatch):
    assert await _controler(_site_temoins(), monkeypatch) == (controle.OK, [])


async def test_controle_dit_le_champ_qui_ne_se_lit_plus(monkeypatch):
    site = _site_temoins()
    temoin = LECTEUR.temoins[0]
    site.pages[temoin.url] = fiche(marque=None, infos="Masse : 2 kg")
    disparu = LECTEUR.temoins[1].url
    site.pages[disparu] = 404

    code, problemes = await _controler(site, monkeypatch)

    assert code == controle.FORME_CHANGEE
    assert problemes == [
        f"- {temoin.url} : marque, poids, dimensions",
        f"- {disparu} : fiche témoin disparue",
    ]


async def test_controle_plan_presque_vide(monkeypatch):
    site = _site_temoins()
    site.produits.clear()
    async with site.client(LECTEUR.hotes) as client:
        code, problemes = await controle.controler(LECTEUR, client)
    assert code == controle.FORME_CHANGEE and "plan du site" in problemes[0]


async def test_controle_site_injoignable(monkeypatch):
    site = _site_temoins()
    site.en_panne = True
    code, _ = await _controler(site, monkeypatch)
    assert code == controle.INJOIGNABLE
