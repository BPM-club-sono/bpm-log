"""Mise à jour du catalogue, droits, recherche et liens avec les modèles."""

import uuid

import pytest
from site_factice import SiteFactice, fiche, url
from sqlalchemy import inspect, select, update

from app.config import settings
from app.models import (
    ArticleFournisseur,
    DeclinaisonArticle,
    EtatCatalogue,
    Fournisseur,
    Modele,
)
from app.models.enums import RoleMembre
from app.services.catalogue import maj

J1 = "2026-01-01T00:00:00+00:00"
J2 = "2026-02-01T00:00:00+00:00"
CABLE = "Longueurs disponibles : 05 — 10 mètres"


@pytest.fixture
async def fournisseur(db_session) -> Fournisseur:
    f = Fournisseur(nom=f"Test {uuid.uuid4().hex[:8]}", catalogue="impact")
    db_session.add(f)
    await db_session.commit()
    return f


@pytest.fixture
def alertes(monkeypatch) -> list[str]:
    envoyees: list[str] = []

    async def _notify(db, role, *, title, body, **_):
        assert role == RoleMembre.ADMIN
        envoyees.append(body)

    monkeypatch.setattr(maj, "notify_role", _notify)
    return envoyees


def ident(objet) -> int:
    """L'identifiant sans relire l'objet : un échec de mise à jour annule la transaction, ce
    qui périme tout ce que la session de test tenait."""
    return inspect(objet).identity[0]


def site_de(nb: int = 5, **kw) -> SiteFactice:
    return SiteFactice(
        {f"p{i}": (J1, fiche(1000 + i, f"Produit {i}", **kw)) for i in range(nb)}
    )


async def synchroniser(db_session, fournisseur, site) -> None:
    await maj.mettre_a_jour(db_session, ident(fournisseur), client_factory=site.client)


async def articles(db_session, fournisseur) -> dict[str, ArticleFournisseur]:
    lignes = await db_session.scalars(
        select(ArticleFournisseur)
        .where(ArticleFournisseur.fournisseur_id == ident(fournisseur))
        .execution_options(populate_existing=True)
    )
    return {a.ref_externe: a for a in lignes}


async def etat(db_session, fournisseur):
    return await maj._etat(db_session, ident(fournisseur))


async def test_import_puis_seules_les_fiches_modifiees(db_session, fournisseur, alertes):
    site = site_de(3)
    await synchroniser(db_session, fournisseur, site)
    lus = await articles(db_session, fournisseur)
    assert sorted(a.nom for a in lus.values()) == ["Produit 0", "Produit 1", "Produit 2"]
    assert lus["1000"].poids == 5.83 and lus["1000"].url == url("p0")

    site.produits["p1"] = (J2, fiche(1001, "Produit 1 bis"))
    site.demandes.clear()
    await synchroniser(db_session, fournisseur, site)

    assert site.fiches_lues() == [url("p1")]
    assert (await articles(db_session, fournisseur))["1001"].nom == "Produit 1 bis"
    e = await etat(db_session, fournisseur)
    assert (e.nb_lus, e.nb_a_lire, e.erreur) == (1, 1, None)
    assert e.dernier_succes and e.fin and alertes == []


async def test_disparition_et_retour_sans_rien_effacer(db_session, fournisseur, alertes):
    site = site_de(5, description=CABLE)
    await synchroniser(db_session, fournisseur, site)
    disparu = site.produits.pop("p0")
    # Une longueur en moins sur une autre fiche.
    site.produits["p1"] = (
        J2,
        fiche(1001, "Produit 1", description="Longueurs disponibles : 05 — 20 mètres"),
    )
    await synchroniser(db_session, fournisseur, site)

    lus = await articles(db_session, fournisseur)
    assert lus["1000"].retire_le is not None and lus["1001"].retire_le is None

    async def longueurs():
        lignes = await db_session.scalars(
            select(DeclinaisonArticle)
            .where(DeclinaisonArticle.article_id == lus["1001"].id)
            .execution_options(populate_existing=True)
        )
        return {d.libelle: d.retire_le is None for d in lignes}

    assert await longueurs() == {"5 m": True, "10 m": False, "20 m": True}

    site.produits["p0"] = disparu
    site.produits["p1"] = ("2026-03-01T00:00:00+00:00", fiche(1001, description=CABLE))
    await synchroniser(db_session, fournisseur, site)

    assert (await articles(db_session, fournisseur))["1000"].retire_le is None
    assert await longueurs() == {"5 m": True, "10 m": True, "20 m": False}


async def test_adresse_changee_garde_le_meme_article(db_session, fournisseur, alertes):
    site = site_de(5)
    await synchroniser(db_session, fournisseur, site)
    avant = (await articles(db_session, fournisseur))["1000"].id
    site.produits["p0-renomme"] = site.produits.pop("p0")

    await synchroniser(db_session, fournisseur, site)

    apres = (await articles(db_session, fournisseur))["1000"]
    assert (apres.id, apres.url, apres.retire_le) == (avant, url("p0-renomme"), None)


@pytest.mark.parametrize("cas", ["tronque", "vide", "illisible", "panne"])
async def test_plan_douteux_ne_retire_rien(db_session, fournisseur, alertes, cas):
    site = site_de(10)
    await synchroniser(db_session, fournisseur, site)
    premier_succes = (await etat(db_session, fournisseur)).dernier_succes
    if cas == "tronque":
        for i in range(3):
            del site.produits[f"p{i}"]
    elif cas == "vide":
        site.produits.clear()
    elif cas == "illisible":
        site.pages["https://impact-even.com/products-sitemap.xml"] = "<html>maintenance"
    else:
        site.en_panne = True

    await synchroniser(db_session, fournisseur, site)
    await synchroniser(db_session, fournisseur, site)

    lus = await articles(db_session, fournisseur)
    assert len(lus) == 10 and all(a.retire_le is None for a in lus.values())
    e = await etat(db_session, fournisseur)
    assert e.erreur and e.fin and e.dernier_succes == premier_succes
    assert len(alertes) == 1, "les Admins ne sont prévenus qu'une fois"


async def test_alerte_rearmee_apres_un_succes(db_session, fournisseur, alertes):
    site = site_de(2)
    for en_panne in (True, False, True):
        site.en_panne = en_panne
        await synchroniser(db_session, fournisseur, site)
    assert len(alertes) == 2


async def test_fiche_sans_nom_garde_l_ancienne(db_session, fournisseur, alertes):
    site = site_de(3)
    await synchroniser(db_session, fournisseur, site)
    site.produits["p0"] = (J2, fiche(1000, None))
    await synchroniser(db_session, fournisseur, site)

    article = (await articles(db_session, fournisseur))["1000"]
    assert article.nom == "Produit 0" and article.retire_le is None
    assert (await etat(db_session, fournisseur)).erreur is None


async def test_trop_de_fiches_illisibles_arrete_et_reprend(db_session, fournisseur, alertes):
    site = site_de(2)
    for i in range(12):
        site.produits[f"x{i}"] = (J1, "<html><body>refonte</body></html>")
    await synchroniser(db_session, fournisseur, site)

    assert "illisibles" in (await etat(db_session, fournisseur)).erreur
    # Les fiches déjà validées restent et ne sont pas relues.
    assert len(await articles(db_session, fournisseur)) == 2
    site.demandes.clear()
    await synchroniser(db_session, fournisseur, site)
    assert url("p0") not in site.demandes


async def test_modeles_jamais_modifies(db_session, fournisseur, alertes, api_import):
    site = site_de(1)
    await synchroniser(db_session, fournisseur, site)
    article = (await articles(db_session, fournisseur))["1000"]
    res = await api_import.post(
        f"catalogue/articles/{article.id}/modele", json={"nom": f"M {uuid.uuid4().hex}"}
    )
    modele_id = res.json()["id"]
    site.produits["p0"] = (J2, fiche(1000, "Tout autre", infos="Poids : 99 kg"))

    await synchroniser(db_session, fournisseur, site)

    modele = await db_session.get(Modele, modele_id, populate_existing=True)
    assert modele.poids == 5.83 and modele.nom.startswith("M ")


async def test_recherche_detail_et_liens(db_session, fournisseur, alertes, api_import):
    marque = f"Éclair{uuid.uuid4().hex[:8]}"
    site = SiteFactice(
        {
            "a": (J1, fiche(1, "Projecteur Œil", marque=marque)),
            "b": (
                J1,
                fiche(
                    2,
                    "Poutre",
                    marque=marque,
                    description="• linéaire de 0,50 m – TST29-L050",
                    infos="Poids ≈ 6 kg / mètre",
                ),
            ),
        }
    )
    await synchroniser(db_session, fournisseur, site)

    async def chercher(q, **params):
        res = await api_import.get(
            "catalogue/articles",
            params={"q": q, "fournisseur_id": fournisseur.id, **params},
        )
        return [a["nom"] for a in res.json()["articles"]]

    assert await chercher("oeil") == ["Projecteur Œil"]
    assert await chercher(marque.lower().replace("é", "e")) == ["Poutre", "Projecteur Œil"]
    assert await chercher("tst29-l050") == ["Poutre"]
    assert await chercher("structures poutre") == ["Poutre"]

    lus = await articles(db_session, fournisseur)
    detail = (await api_import.get(f"catalogue/articles/{lus['2'].id}")).json()
    [declinaison] = detail["declinaisons"]

    nom = f"Poutre {uuid.uuid4().hex[:8]}"
    res = await api_import.post(
        f"catalogue/articles/{lus['1'].id}/modele", json={"nom": nom}
    )
    assert res.status_code == 201
    modele = res.json()
    assert (modele["marque"], modele["description"].split("\n")[0]) == (
        marque,
        "• Alliage imaginaire",
    )
    en_base = await db_session.get(Modele, modele["id"])
    assert (en_base.poids, en_base.longueur, en_base.hauteur) == (5.83, 50.0, 28.7)
    doublon = await api_import.post(
        f"catalogue/articles/{lus['1'].id}/modele", json={"nom": nom}
    )
    assert doublon.status_code == 409

    chemin = f"modeles/{modele['id']}/references"
    # La déclinaison d'un autre article est refusée.
    mauvais = await api_import.put(
        chemin, json={"article_id": lus["1"].id, "declinaison_id": declinaison["id"]}
    )
    assert mauvais.status_code == 404
    res = await api_import.put(
        chemin, json={"article_id": lus["2"].id, "declinaison_id": declinaison["id"]}
    )
    [reference] = res.json()
    assert (reference["article_nom"], reference["declinaison_code"]) == ("Poutre", "TST29-L050")
    assert (await api_import.delete(f"{chemin}/{fournisseur.id}")).status_code == 204
    assert (await api_import.get(chemin)).json() == []

    await db_session.execute(
        update(ArticleFournisseur)
        .where(ArticleFournisseur.id == lus["2"].id)
        .values(retire_le=lus["2"].lu_le)
    )
    assert await chercher("poutre") == []
    assert await chercher("poutre", retires=True) == ["Poutre"]


async def test_droits(db_session, fournisseur, staff_import, api_import, monkeypatch):
    lances: list[list[int]] = []
    monkeypatch.setattr(maj, "lancer", lambda ids: lances.append(ids) or True)
    base = f"fournisseurs/{fournisseur.id}"

    staff_import.role = RoleMembre.TECH
    assert (await api_import.get("catalogue/articles")).status_code == 403
    assert (await api_import.get(f"{base}/catalogue")).status_code == 403
    assert (await api_import.put("modeles/1/references", json={"article_id": 1})).status_code == 403

    staff_import.role = RoleMembre.STAFF
    assert (await api_import.get(f"{base}/catalogue")).status_code == 200
    assert (await api_import.post(f"{base}/catalogue/maj")).status_code == 403
    assert (await api_import.patch(base, json={"catalogue": None})).status_code == 403
    # Le reste de la fiche fournisseur reste modifiable par le Staff.
    assert (
        await api_import.patch(base, json={"contact": "x", "catalogue": "impact"})
    ).status_code == 200

    staff_import.role = RoleMembre.ADMIN
    # Réglage éteint : rien ne part.
    etat_lu = (await api_import.get(f"{base}/catalogue")).json()
    assert etat_lu["sync_active"] is False
    assert (await api_import.post(f"{base}/catalogue/maj")).status_code == 409
    assert lances == []

    monkeypatch.setattr(settings, "catalogue_sync", True)
    assert (await api_import.post(f"{base}/catalogue/maj")).status_code == 202
    assert lances == [[fournisseur.id]]
    assert (await api_import.patch(base, json={"catalogue": "inconnu"})).status_code == 422
    assert (await api_import.patch(base, json={"catalogue": None})).json()["catalogue"] is None
    assert (await api_import.post(f"{base}/catalogue/maj")).status_code == 409


def test_tache_de_nuit_selon_le_reglage(monkeypatch):
    from app.services import scheduler

    class Faux:
        def __init__(self):
            self.taches: list[str] = []

        def add_job(self, *_, id, **__):
            self.taches.append(id)

        def start(self):
            pass

        def shutdown(self, **_):
            pass

    for actif in (False, True):
        monkeypatch.setattr(settings, "catalogue_sync", actif)
        monkeypatch.setattr(scheduler, "AsyncIOScheduler", Faux)
        monkeypatch.setattr(scheduler, "_scheduler", None)
        scheduler.start_scheduler()
        assert ("catalogue" in scheduler._scheduler.taches) is actif


async def test_une_seule_mise_a_jour_a_la_fois(monkeypatch):
    import asyncio

    porte = asyncio.Event()

    async def _executer(_ids):
        await porte.wait()

    monkeypatch.setattr(maj, "_executer", _executer)
    assert maj.lancer([1]) is True
    assert maj.lancer([2]) is False
    assert maj.en_cours(1) and not maj.en_cours(2)
    porte.set()
    await maj._tache
    assert not maj.en_cours()


# --- Fiches à moitié lisibles, remplacées, renommées ------------------------


def page(i: int, **kw) -> tuple[str, str]:
    return (J2, fiche(1000 + i, f"Produit {i}", **kw))


@pytest.mark.parametrize("champ", ["description", "infos"])
async def test_fiche_isolee_qui_perd_un_champ_passe(db_session, fournisseur, alertes, champ):
    """Seule à changer cette nuit-là : les fiches inchangées servent de témoins."""
    site = site_de(8)
    await synchroniser(db_session, fournisseur, site)
    site.produits["p0"] = page(0, **{champ: ""})

    await synchroniser(db_session, fournisseur, site)

    assert getattr((await articles(db_session, fournisseur))["1000"], champ) is None
    assert (await etat(db_session, fournisseur)).erreur is None and alertes == []


@pytest.mark.parametrize("nb_changees", [1, 8])
@pytest.mark.parametrize("champ", ["description", "infos", "declinaisons"])
async def test_champ_perdu_partout_garde_les_anciennes(
    db_session, fournisseur, alertes, champ, nb_changees
):
    """Le site a changé de forme, que l'on relise une fiche ou tout le catalogue."""
    site = site_de(8, description=CABLE)
    await synchroniser(db_session, fournisseur, site)
    perte = {"description" if champ == "declinaisons" else champ: ""}
    if champ == "declinaisons":
        perte = {"description": "Longueurs : voir ailleurs"}
    for i in range(8):
        date = J2 if i < nb_changees else J1
        site.produits[f"p{i}"] = (date, fiche(1000 + i, f"Produit {i}", **perte))

    await synchroniser(db_session, fournisseur, site)

    lus = await articles(db_session, fournisseur)
    assert all(a.description and a.infos and a.retire_le is None for a in lus.values())
    actives = await db_session.scalars(
        select(DeclinaisonArticle.retire_le)
        .join(ArticleFournisseur)
        .where(ArticleFournisseur.fournisseur_id == ident(fournisseur))
    )
    assert list(actives) == [None] * 16
    assert "forme" in (await etat(db_session, fournisseur)).erreur and len(alertes) == 1


async def test_quelques_fiches_toutes_illisibles(db_session, fournisseur, alertes):
    site = site_de(8)
    await synchroniser(db_session, fournisseur, site)
    for i in range(3):
        site.produits[f"p{i}"] = (J2, "<html>refonte</html>")

    await synchroniser(db_session, fournisseur, site)

    assert "Aucune des 3" in (await etat(db_session, fournisseur)).erreur
    assert len(alertes) == 1


async def test_une_seule_page_cassee_n_est_pas_une_panne(db_session, fournisseur, alertes):
    site = site_de(8)
    await synchroniser(db_session, fournisseur, site)
    site.produits["p0"] = (J2, "<html>refonte</html>")

    await synchroniser(db_session, fournisseur, site)

    assert (await etat(db_session, fournisseur)).erreur is None


async def test_fiche_recreee_garde_la_ligne_et_les_liens(
    db_session, fournisseur, alertes, api_import
):
    site = SiteFactice({"cable": (J1, fiche(1, "Câble", description=CABLE, slug="cable"))})
    await synchroniser(db_session, fournisseur, site)
    article = (await articles(db_session, fournisseur))["1"]
    detail = (await api_import.get(f"catalogue/articles/{article.id}")).json()
    cinq = detail["declinaisons"][0]
    assert cinq["code"] == "CABLE-5M"
    cree = await api_import.post(
        f"catalogue/articles/{article.id}/modele",
        json={"nom": f"Câble {uuid.uuid4().hex}", "declinaison_id": cinq["id"]},
    )

    async def lien():
        [ref] = (await api_import.get(f"modeles/{cree.json()['id']}/references")).json()
        return ref["article_id"], ref["declinaison_id"], ref["declinaison_code"], ref["retire_le"]

    # Recréée à la même adresse, puis renommée : toujours le même produit.
    site.produits["cable"] = (J2, fiche(2, "Câble", description=CABLE, slug="cable"))
    await synchroniser(db_session, fournisseur, site)
    assert list(await articles(db_session, fournisseur)) == ["2"]
    assert await lien() == (ident(article), cinq["id"], "CABLE-5M", None)

    del site.produits["cable"]
    site.produits["cable-neuf"] = (J2, fiche(2, "Câble", description=CABLE, slug="cable-neuf"))
    await synchroniser(db_session, fournisseur, site)
    assert await lien() == (ident(article), cinq["id"], "CABLE-5M", None)


async def test_deux_articles_a_la_meme_adresse(db_session, fournisseur, alertes):
    """Un produit déplacé à l'adresse d'un autre : l'ancien occupant est retiré."""
    site = site_de(8)
    await synchroniser(db_session, fournisseur, site)
    del site.produits["p1"]
    site.produits["p0"] = (J2, fiche(1001, "Produit 1"))

    await synchroniser(db_session, fournisseur, site)

    lus = await articles(db_session, fournisseur)
    assert lus["1000"].retire_le is not None and lus["1001"].retire_le is None
    site.demandes.clear()
    await synchroniser(db_session, fournisseur, site)
    assert site.fiches_lues() == []


async def test_renomme_et_illisible_n_est_pas_retire(db_session, fournisseur, alertes):
    site = site_de(8)
    await synchroniser(db_session, fournisseur, site)
    del site.produits["p0"]
    del site.produits["p1"]
    site.produits["p0-neuf"] = (J1, 500)

    await synchroniser(db_session, fournisseur, site)

    lus = await articles(db_session, fournisseur)
    assert all(a.retire_le is None for a in lus.values())


async def test_refus_de_la_base_ne_bloque_pas_la_suite(db_session, fournisseur, alertes):
    site = site_de(3)
    site.produits["p0"] = (J1, fiche(1000, "Produit 0", description="a\x00b"))

    await synchroniser(db_session, fournisseur, site)

    assert sorted(await articles(db_session, fournisseur)) == ["1001", "1002"]
    assert (await etat(db_session, fournisseur)).erreur is None


async def test_modele_et_lien_dans_la_meme_transaction(
    db_session, fournisseur, alertes, api_import, monkeypatch
):
    from app.routers import catalogue

    await synchroniser(db_session, fournisseur, site_de(1))
    article = (await articles(db_session, fournisseur))["1000"]

    async def _coupure(*_):
        raise RuntimeError("coupure")

    monkeypatch.setattr(catalogue, "_lier", _coupure)
    nom = f"Modèle {uuid.uuid4().hex}"
    with pytest.raises(RuntimeError):
        await api_import.post(f"catalogue/articles/{article.id}/modele", json={"nom": nom})
    await db_session.rollback()

    assert await db_session.scalar(select(Modele.id).where(Modele.nom == nom)) is None


async def test_fin_pendant_la_lecture_de_l_etat(
    db_session, fournisseur, api_import, monkeypatch
):
    """La tâche s'achève juste après la lecture de l'état : ce n'est pas une interruption."""
    from datetime import UTC, datetime

    db_session.add(EtatCatalogue(fournisseur_id=fournisseur.id, debut=datetime.now(UTC)))
    await db_session.commit()
    finie = False
    lire = db_session.get

    async def _get(modele, *args, **kw):
        nonlocal finie
        objet = await lire(modele, *args, **kw)
        finie = finie or modele is EtatCatalogue
        return objet

    monkeypatch.setattr(db_session, "get", _get)
    monkeypatch.setattr(maj, "en_cours", lambda _id=None: not finie)

    res = await api_import.get(f"fournisseurs/{fournisseur.id}/catalogue")

    assert res.json()["erreur"] is None
