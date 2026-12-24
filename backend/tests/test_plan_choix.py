"""Choix « BPM ou loueur » d'un plan, par l'API : propositions, répartition, droits."""

import uuid
from datetime import UTC, date, datetime

import pytest
from conftest import surcharger_app
from mvr_factice import mvr
from sqlalchemy import select
from test_plan_api import _deposer, _ligne, _modele, _nom, _ponts, _presta

from app.models import (
    AllocationPresta,
    ArticleFournisseur,
    CorrespondancePlan,
    DeclinaisonArticle,
    Equipment,
    Fournisseur,
    Membre,
    ReferenceFournisseur,
)
from app.models.enums import RoleMembre
from app.services import plan_mvr


def _serie() -> str:
    """Série de ponts qu'aucune donnée de la base de dev ne porte."""
    n = uuid.uuid4().int
    lettres = "".join(chr(97 + (n >> d) % 26) for d in (0, 8, 16, 24))
    return f"{lettres}{n % 90 + 10}".upper()


async def _loueur(db, **kw) -> Fournisseur:
    f = Fournisseur(nom=_nom("Loueur"), **kw)
    db.add(f)
    await db.flush()
    return f


async def _article(db, fournisseur, nom: str, declinaisons=(), **kw) -> ArticleFournisseur:
    a = ArticleFournisseur(
        fournisseur_id=fournisseur.id,
        ref_externe=uuid.uuid4().hex,
        url=f"https://loueur.example/{uuid.uuid4().hex}/",
        nom=nom,
        **kw,
    )
    db.add(a)
    await db.flush()
    for code, libelle in declinaisons:
        db.add(DeclinaisonArticle(article_id=a.id, code=code, libelle=libelle))
    await db.flush()
    return a


async def _choisir(api, presta, nom, genre="pont", **choix):
    return await api.put(
        f"prestations/{presta.id}/plan/correspondances",
        json={"genre": genre, "nom": nom, **choix},
    )


async def _repartir(api, presta, nom, bpm, genre="pont"):
    return await api.put(
        f"prestations/{presta.id}/plan/repartition",
        json={"genre": genre, "nom": nom, "bpm": bpm},
    )


async def test_le_sur_est_preselectionne_noir_avant_alu(api_import, db_session):
    nom = f"{_serie()}-C204"
    f = await _loueur(db_session)
    alu = await _article(db_session, f, f"angle {nom} alu")
    noir = await _article(db_session, f, f"angle {nom} noir")
    p = await _presta(db_session)

    plan = (await _deposer(api_import, p, mvr(*_ponts(nom, 4)))).json()
    ligne = _ligne(plan, nom)
    assert plan["catalogue_vide"] is False
    assert [r["article_id"] for r in ligne["propositions"]] == [noir.id, alu.id]
    assert ligne["reference"]["article_id"] == noir.id
    assert (ligne["reference"]["confiance"], ligne["reference"]["motif"]) == ("sur", "code")
    assert (ligne["a_louer"], ligne["a_choisir"], ligne["reference_choisie"]) == (4, False, False)


async def test_un_probable_reste_a_choisir_puis_le_choix_vaut_pour_tous_les_plans(
    api_import, db_session
):
    nom = f"{_serie()}-C204"
    f = await _loueur(db_session)
    infos = f"Références équivalentes : {nom}"
    autre = await _article(db_session, f, "angle autre série", infos=infos)
    p1, p2 = await _presta(db_session), await _presta(db_session)
    contenu = mvr(*_ponts(nom, 2))
    ligne = _ligne((await _deposer(api_import, p1, contenu)).json(), nom)
    assert (ligne["reference"], ligne["a_choisir"]) == (None, True)
    assert [r["motif"] for r in ligne["propositions"]] == ["equivalent"]

    r = await _choisir(
        api_import, p1, nom, reference={"fournisseur_id": f.id, "article_id": autre.id}
    )
    assert r.status_code == 200, r.text
    ligne = _ligne((await _deposer(api_import, p2, contenu)).json(), nom)
    assert (ligne["reference"]["article_id"], ligne["reference_choisie"]) == (autre.id, True)
    assert (ligne["a_choisir"], ligne["memorise"]) == (False, False)


async def test_modele_et_loueur_coexistent_et_se_retirent_separement(api_import, db_session):
    nom = _nom("ACME")
    m = await _modele(db_session, _nom("Lyre"), 1)
    f = await _loueur(db_session)
    a = await _article(db_session, f, "Lyre du loueur")
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 3)))
    await _choisir(api_import, p, nom, reference={"fournisseur_id": f.id, "article_id": a.id})
    ligne = _ligne((await _choisir(api_import, p, nom, modele_id=m.id)).json(), nom)
    assert (ligne["modele_id"], ligne["bpm"], ligne["a_louer"]) == (m.id, 1, 2)
    assert ligne["reference"]["article_id"] == a.id

    # Ignorer ne perd rien.
    ligne = _ligne((await _choisir(api_import, p, nom, ignorer=True)).json(), nom)
    assert (ligne["ignore"], ligne["a_louer"], ligne["reference"]) == (True, 0, None)
    ligne = _ligne((await _choisir(api_import, p, nom, ignorer=False)).json(), nom)
    assert (ligne["modele_id"], ligne["reference"]["article_id"]) == (m.id, a.id)

    ligne = _ligne((await _choisir(api_import, p, nom, reference=None)).json(), nom)
    assert (ligne["modele_id"], ligne["reference"]) == (m.id, None)
    await _choisir(api_import, p, nom, modele_id=None)
    restants = await db_session.scalars(
        select(CorrespondancePlan).where(CorrespondancePlan.nom == nom)
    )
    assert restants.all() == []


async def test_ligne_libre_et_reference_retiree(api_import, db_session):
    nom = _nom("Truc")
    f = await _loueur(db_session)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    ligne = _ligne(
        (await _choisir(api_import, p, nom, reference={"fournisseur_id": f.id})).json(), nom
    )
    assert (ligne["reference"]["article_id"], ligne["a_choisir"]) == (None, False)

    a = await _article(db_session, f, "Truc du loueur")
    await _choisir(api_import, p, nom, reference={"fournisseur_id": f.id, "article_id": a.id})
    a.retire_le = datetime.now(UTC)
    await db_session.flush()
    ligne = _ligne((await api_import.get(f"prestations/{p.id}/plan")).json(), nom)
    assert ligne["propositions"] == []
    assert (ligne["reference"]["article_id"], ligne["reference"]["retiree"]) == (a.id, True)


async def test_le_modele_deja_lie_rend_sure_sa_reference(api_import, db_session):
    nom = _nom("ACME")
    m = await _modele(db_session, nom)
    f = await _loueur(db_session)
    a = await _article(
        db_session, f, "Nom sans rapport", declinaisons=[("X-1", "1 m"), ("X-2", "2 m")]
    )
    d = await db_session.scalar(
        select(DeclinaisonArticle).where(
            DeclinaisonArticle.article_id == a.id, DeclinaisonArticle.code == "X-2"
        )
    )
    db_session.add(
        ReferenceFournisseur(
            modele_id=m.id, fournisseur_id=f.id, article_id=a.id, declinaison_id=d.id
        )
    )
    p = await _presta(db_session)
    ligne = _ligne((await _deposer(api_import, p, mvr(*_ponts(nom, 1)))).json(), nom)
    ref = ligne["reference"]
    assert (ref["declinaison_code"], ref["motif"], ref["confiance"]) == ("X-2", "modele", "sur")


async def test_reference_incoherente_refusee(api_import, db_session):
    nom = _nom("Truc")
    f, g = await _loueur(db_session), await _loueur(db_session)
    a = await _article(db_session, f, "A", declinaisons=[("A-1", "1 m")])
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    for ref in (
        {"fournisseur_id": g.id, "article_id": a.id},
        {"fournisseur_id": f.id, "article_id": a.id, "declinaison_id": 0},
        {"fournisseur_id": f.id, "declinaison_id": 1},
        {"fournisseur_id": 0},
    ):
        assert (await _choisir(api_import, p, nom, reference=ref)).status_code == 404, ref


async def test_repartition_bornee_respectee_par_l_ajout(api_import, db_session):
    nom = _nom("Pont")
    await _modele(db_session, nom, 3)
    p, voisine = await _presta(db_session), await _presta(db_session)
    contenu = mvr(*_ponts(nom, 4))
    ligne = _ligne((await _deposer(api_import, p, contenu)).json(), nom)
    assert (ligne["bpm"], ligne["bpm_max"], ligne["a_louer"]) == (3, 3, 1)

    r = await _repartir(api_import, p, nom, 4)
    assert r.status_code == 422, r.text
    ligne = _ligne((await _repartir(api_import, p, nom, 1)).json(), nom)
    assert (ligne["bpm"], ligne["a_louer"], ligne["repartition_manuelle"]) == (1, 3, True)

    # Propre à la prestation.
    ligne = _ligne((await _deposer(api_import, voisine, contenu)).json(), nom)
    assert (ligne["bpm"], ligne["repartition_manuelle"]) == (3, False)

    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).json()["ajoutes"] == 1
    ligne = _ligne((await _repartir(api_import, p, nom, None)).json(), nom)
    assert (ligne["bpm"], ligne["deja"], ligne["repartition_manuelle"]) == (3, 1, False)


async def test_la_repartition_survit_au_reimport_sauf_si_la_quantite_change(
    api_import, db_session
):
    a, b = _nom("Pont"), _nom("Pont")
    await _modele(db_session, a, 3)
    await _modele(db_session, b, 3)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(a, 2), *_ponts(b, 2)))
    await _repartir(api_import, p, a, 0)
    await _repartir(api_import, p, b, 1)

    plan = (await _deposer(api_import, p, mvr(*_ponts(a, 2), *_ponts(b, 3)))).json()
    assert (_ligne(plan, a)["bpm"], _ligne(plan, a)["repartition_manuelle"]) == (0, True)
    ligne = _ligne(plan, b)
    assert (ligne["bpm"], ligne["repartition_manuelle"], ligne["repartition_perimee"]) == (
        3,
        False,
        True,
    )
    # Revenir à l'ancienne quantité ne ressuscite pas l'ancien choix.
    plan = (await _deposer(api_import, p, mvr(*_ponts(a, 2), *_ponts(b, 2)))).json()
    assert _ligne(plan, b)["repartition_perimee"] is True
    assert _ligne((await _repartir(api_import, p, b, 1)).json(), b)["repartition_perimee"] is False


async def test_repartition_d_un_type_absent_ou_ignore(api_import, db_session):
    nom = _nom("Pont")
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    assert (await _repartir(api_import, p, "inconnu", 0)).status_code == 404
    await _choisir(api_import, p, nom, ignorer=True)
    assert (await _repartir(api_import, p, nom, 0)).status_code == 422


@pytest.mark.parametrize("suite", ["correspondances", "repartition"])
async def test_un_tech_voit_les_propositions_mais_ne_choisit_pas(client, db_session, suite):
    p = await _presta(db_session)
    tech = Membre(email=f"{uuid.uuid4().hex[:8]}@bpm.example", role=RoleMembre.TECH)
    db_session.add(tech)
    await db_session.flush()
    with surcharger_app(db_session, tech):
        url = f"/api/prestations/{p.id}/plan"
        assert (await client.get(url)).status_code == 200
        corps = {"genre": "pont", "nom": "x", "bpm": 0}
        assert (await client.put(f"{url}/{suite}", json=corps)).status_code == 403


async def test_retenue_puis_retiree_compte_a_choisir(api_import, db_session):
    nom = _nom("Truc")
    f = await _loueur(db_session)
    a = await _article(db_session, f, "Truc du loueur")
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    await _choisir(api_import, p, nom, reference={"fournisseur_id": f.id, "article_id": a.id})
    a.retire_le = datetime.now(UTC)
    await db_session.flush()
    ligne = _ligne((await api_import.get(f"prestations/{p.id}/plan")).json(), nom)
    assert (ligne["reference"]["retiree"], ligne["a_choisir"]) == (True, True)


async def test_changer_de_modele_remet_la_repartition_en_automatique(api_import, db_session):
    nom = _nom("ACME")
    m = await _modele(db_session, _nom("Lyre"), 3)
    autre = await _modele(db_session, _nom("Lyre"), 3)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 2)))
    await _choisir(api_import, p, nom, modele_id=m.id)
    await _repartir(api_import, p, nom, 0)
    # Le même modèle : rien ne change.
    ligne = _ligne((await _choisir(api_import, p, nom, modele_id=m.id)).json(), nom)
    assert (ligne["bpm"], ligne["repartition_manuelle"]) == (0, True)
    ligne = _ligne((await _choisir(api_import, p, nom, modele_id=autre.id)).json(), nom)
    assert (ligne["bpm"], ligne["repartition_manuelle"], ligne["repartition_perimee"]) == (
        2,
        False,
        False,
    )


@pytest.mark.parametrize("route", ["repartition", "correspondances", "ajout"])
async def test_une_lecture_du_catalogue_par_requete(api_import, db_session, monkeypatch, route):
    nom = _nom("Pont")
    await _modele(db_session, nom, 1)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    lectures = []
    lire = plan_mvr._catalogue

    async def compter(db):
        lectures.append(1)
        return await lire(db)

    monkeypatch.setattr(plan_mvr, "_catalogue", compter)
    if route == "ajout":
        r = await api_import.post(f"prestations/{p.id}/plan/ajout")
    elif route == "repartition":
        r = await _repartir(api_import, p, nom, 0)
    else:
        r = await _choisir(api_import, p, nom, ignorer=True)
    assert r.status_code == 200, r.text
    assert len(lectures) == 1


async def test_bpm_parc_distingue_rien_possede_de_rien_de_libre(api_import, db_session):
    a, b = _nom("Pont"), _nom("Pont")
    m = await _modele(db_session, a, 1)
    await _modele(db_session, b)
    autre = await _presta(db_session, date_debut=date(2031, 10, 31))
    unite = await db_session.scalar(select(Equipment).where(Equipment.modele_id == m.id))
    db_session.add(AllocationPresta(presta_id=autre.id, equipment_id=unite.id))
    p = await _presta(db_session, date_debut=date(2031, 10, 31))
    plan = (await _deposer(api_import, p, mvr(*_ponts(a, 1), *_ponts(b, 1)))).json()
    assert [(_ligne(plan, n)["bpm_parc"], _ligne(plan, n)["bpm_max"]) for n in (a, b)] == [
        (1, 0),
        (0, 0),
    ]
