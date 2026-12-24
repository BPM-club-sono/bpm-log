"""La demande de devis à un loueur : regroupement, addition, champs absents, droits."""

import uuid
from datetime import UTC, date, datetime

from conftest import surcharger_app
from mvr_factice import mvr, objet
from sqlalchemy import select
from test_plan_api import _deposer, _modele, _nom, _ponts, _presta
from test_plan_choix import _article, _choisir, _loueur

from app.models import DeclinaisonArticle, Membre
from app.models.enums import RoleMembre
from app.services.demande import SANS_RUBRIQUE


async def _demande(api, presta, loueur) -> dict:
    r = await api.get(f"prestations/{presta.id}/plan/demande/{loueur.id}")
    assert r.status_code == 200, r.text
    return r.json()


async def test_les_types_d_une_meme_reference_s_additionnent_par_rubrique(api_import, db_session):
    a, b, c, d = (_nom(x) for x in ("A", "B", "C", "D"))
    f = await _loueur(db_session, contact="Camille Exemple")
    autre = await _loueur(db_session)
    poutre = await _article(
        db_session,
        f,
        "Poutre carrée",
        [("P-L100", "Longueur 1 m"), ("CABLE-X-5M", "5 m")],
        rubrique="Structure › Poutres",
    )
    nue = await _article(db_session, f, "Élingue")
    nue.url = "http://loueur.example/pas-sur/"
    await db_session.flush()
    plan = await _presta(db_session, date_debut=date(2033, 11, 1))
    p = await _deposer(
        api_import, plan, mvr(*_ponts(a, 2), *_ponts(b, 3), *_ponts(c, 1), *_ponts(d, 4))
    )
    declinaisons = dict(
        (
            await db_session.execute(
                select(DeclinaisonArticle.code, DeclinaisonArticle.id).where(
                    DeclinaisonArticle.article_id == poutre.id
                )
            )
        ).all()
    )
    assert p.status_code == 200
    for nom, article, declinaison in (
        (a, poutre, "P-L100"),
        (b, poutre, "P-L100"),
        (c, poutre, "CABLE-X-5M"),
        (d, nue, None),
    ):
        await _choisir(
            api_import,
            plan,
            nom,
            reference={
                "fournisseur_id": f.id,
                "article_id": article.id,
                "declinaison_id": declinaisons.get(declinaison),
            },
        )

    demande = await _demande(api_import, plan, f)
    assert (demande["prestation"], demande["fournisseur"]) == ("Halloween", f.nom)
    assert (demande["date_debut"], demande["date_fin"]) == ("2033-11-01", None)
    assert (demande["responsable"], demande["contact"]) == (None, "Camille Exemple")
    assert [r["nom"] for r in demande["rubriques"]] == ["Structure › Poutres", SANS_RUBRIQUE]
    poutres, autres = (r["articles"] for r in demande["rubriques"])
    assert [(x["declinaison"], x["code"], x["quantite"]) for x in poutres] == [
        ("Longueur 1 m", "P-L100", 5),
        # Un code formé sur l'adresse de la fiche n'est pas un code du loueur.
        ("5 m", None, 1),
    ]
    assert poutres[0]["url"] == poutre.url
    assert [(x["nom"], x["url"], x["quantite"]) for x in autres] == [("Élingue", None, 4)]
    assert (demande["libres"], demande["retirees"], demande["a_choisir"]) == ([], [], 0)
    vide = await _demande(api_import, plan, autre)
    assert (vide["rubriques"], vide["libres"]) == ([], [])


async def test_ligne_libre_retiree_a_choisir_et_responsable(api_import, db_session):
    libre, parti, reste = (_nom(x) for x in ("Libre", "Parti", "Reste"))
    f = await _loueur(db_session)
    article = await _article(db_session, f, "Bientôt retiré")
    chef = Membre(
        email=f"{uuid.uuid4().hex[:8]}@bpm.example",
        prenom="Zoé",
        nom="Lefèvre",
        role=RoleMembre.TECH,
    )
    db_session.add(chef)
    await db_session.flush()
    p = await _presta(db_session, responsable_membre_id=chef.id)
    # Deux unités BPM : elles ne sont pas à demander.
    m = await _modele(db_session, _nom("Lyre"), 2)
    await _deposer(api_import, p, mvr(*_ponts(libre, 5), *_ponts(parti, 2), *_ponts(reste, 3)))
    await _choisir(api_import, p, libre, modele_id=m.id)
    await _choisir(api_import, p, libre, reference={"fournisseur_id": f.id})
    await _choisir(
        api_import, p, parti, reference={"fournisseur_id": f.id, "article_id": article.id}
    )
    article.retire_le = datetime.now(UTC)
    await db_session.flush()

    demande = await _demande(api_import, p, f)
    assert demande["rubriques"] == []
    assert demande["libres"] == [{"genre": "pont", "nom": libre, "quantite": 3}]
    assert demande["retirees"] == [{"nom": "Bientôt retiré", "quantite": 2}]
    # La retirée compte avec celles qui n'ont pas de référence.
    assert demande["a_choisir"] == 5
    assert demande["responsable"] == "Zoé Lefèvre"
    assert chef.email not in str(demande)

    # Sans nom, pas de repli sur l'adresse.
    chef.prenom = chef.nom = None
    await db_session.flush()
    demande = await _demande(api_import, p, f)
    assert demande["responsable"] is None
    assert chef.email not in str(demande)


async def test_droits_et_absents(api_import, db_session):
    f = await _loueur(db_session)
    p = await _presta(db_session)
    url = f"prestations/{p.id}/plan/demande/{f.id}"
    assert (await api_import.get(url)).status_code == 404  # pas de plan
    await _deposer(api_import, p, mvr(*_ponts(_nom("X"), 1)))
    assert (await api_import.get(url)).status_code == 200
    assert (await api_import.get(f"prestations/{p.id}/plan/demande/0")).status_code == 404

    tech = Membre(email=f"{uuid.uuid4().hex[:8]}@bpm.example", role=RoleMembre.TECH)
    db_session.add(tech)
    await db_session.flush()
    with surcharger_app(db_session, tech):
        assert (await api_import.get(url)).status_code == 403


async def test_un_ecran_illisible_est_signale(api_import, db_session):
    f = await _loueur(db_session)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(objet("VideoScreen", "Mur LED", "ECRAN")))
    assert (await _demande(api_import, p, f))["illisibles"] == 1
