"""Matériel compté : activation, sync des mouvements, réglages, arrêt."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from conftest import make_equipment, surcharger_app
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select

from app.models import (
    AllocationPresta,
    Categorie,
    ChampSpecification,
    Equipment,
    EquipmentQuantite,
    Membre,
    Modele,
    MouvementQuantite,
    Prestation,
    ValeurSpecification,
)
from app.models.enums import StatutAllocation, TypeChampSpec, TypePrestation
from app.routers.equipment import create_equipment, update_equipment
from app.schemas.equipment import EquipmentCreate, EquipmentUpdate
from app.schemas.quantite import QuantiteCreate


@pytest.fixture
async def staff(db_session, membre_id) -> Membre:
    return await db_session.get(Membre, membre_id)


async def _creer(s, staff, nom="Barnier", **quantite):
    return await create_equipment(
        EquipmentCreate(nom=nom, quantite=QuantiteCreate(**quantite)), staff, s
    )


def _mouvement(eq_id: int, delta, type_="quantite_delta", quand=None, uid=None) -> dict:
    return {
        "uuid_client": str(uid or uuid.uuid4()),
        "type": type_,
        "offline_created_at": (quand or datetime.now(UTC)).isoformat(),
        "payload": {"equipment_id": eq_id, "delta": delta},
    }


async def _sync(client, s, membre, *items) -> dict:
    with surcharger_app(s, membre):
        rep = await client.post("/api/sync/batch", json={"items": list(items)})
        assert rep.status_code == 200, rep.text
        return rep.json()


async def _fiche(client, s, membre, eq_id: int) -> dict:
    with surcharger_app(s, membre):
        return (await client.get(f"/api/equipments/{eq_id}")).json()


async def test_creation_et_lecture(db_session, staff):
    cables = await _creer(
        db_session, staff, "Flight XLR", depart=37, quantite_attendue=40, unite="  câbles "
    )
    q = cables.quantite
    assert (q.actuelle, q.quantite_attendue, q.ecart, q.unite) == (37, 40, -3, "câbles")
    assert q.stock_bas is False  # pas de seuil : rien à signaler
    assert [(m.delta, m.note) for m in q.historique] == [(37, "Quantité de départ")]

    barnier = (await _creer(db_session, staff, depart=5, seuil_alerte=5, unite="")).quantite
    assert (barnier.ecart, barnier.stock_bas, barnier.unite) == (None, True, None)


async def test_une_unite_n_a_pas_de_quantite(db_session, staff):
    m = Modele(nom=f"Lyre {uuid.uuid4().hex[:6]}")
    db_session.add(m)
    await db_session.flush()
    eq = await create_equipment(EquipmentCreate(nom="Lyre", modele_id=m.id), staff, db_session)
    assert eq.quantite is None


def test_quantites_negatives_refusees():
    for champ in ("depart", "quantite_attendue", "seuil_alerte"):
        with pytest.raises(ValidationError):
            QuantiteCreate(**{champ: -1})


@pytest.mark.parametrize("extra", [{"est_contenant": True}, {"modele_id": 1}])
async def test_compte_exclut_flight_et_modele(db_session, staff, extra):
    with pytest.raises(HTTPException) as exc:
        await create_equipment(
            EquipmentCreate(nom="X", quantite=QuantiteCreate(), **extra), staff, db_session
        )
    assert exc.value.status_code == 400


async def test_sync_additionne_dans_tous_les_ordres(client, db_session, staff):
    """1 en stock, −3 puis +5 : l'ancien bornage à zéro donnait 5 ou 3 selon l'arrivée."""
    t0 = datetime.now(UTC)
    resultats = []
    for ordre in (1, -1):
        eq = await _creer(db_session, staff, depart=1)
        lots = [
            _mouvement(eq.id, -3, quand=t0),
            _mouvement(eq.id, 5, quand=t0 + timedelta(minutes=1)),
        ][::ordre]
        # Deux téléphones : deux lots séparés, dans un ordre puis dans l'autre.
        for item in lots:
            assert (await _sync(client, db_session, staff, item))["conflicts"] == []
        resultats.append((await _fiche(client, db_session, staff, eq.id))["quantite"]["actuelle"])
    assert resultats == [3, 3]


async def test_sync_idempotente(client, db_session, staff):
    eq = await _creer(db_session, staff, depart=10)
    item = _mouvement(eq.id, -2)
    await _sync(client, db_session, staff, item)
    rejoue = await _sync(client, db_session, staff, item)
    assert rejoue == {"applied": [item["uuid_client"]], "conflicts": []}
    fiche = await _fiche(client, db_session, staff, eq.id)
    assert fiche["quantite"]["actuelle"] == 8
    assert fiche["quantite"]["historique"][0]["delta"] == -2
    assert fiche["scans"][0]["type_action"] == "Comptage"


@pytest.mark.parametrize("ancien", ["vrac_delta", "conso_delta"])
async def test_saisies_d_avant_la_fusion_encore_acceptees(client, db_session, staff, ancien):
    eq = await _creer(db_session, staff, depart=10)
    rep = await _sync(client, db_session, staff, _mouvement(eq.id, -4, type_=ancien))
    assert rep["conflicts"] == []
    assert (await _fiche(client, db_session, staff, eq.id))["quantite"]["actuelle"] == 6


async def test_sync_refuse_une_unite_et_un_delta_invalide(client, db_session, staff):
    lyre = await make_equipment(db_session, "Lyre")
    compte = await _creer(db_session, staff, depart=1)
    rep = await _sync(
        client,
        db_session,
        staff,
        _mouvement(lyre.id, 1),
        _mouvement(compte.id, 0),
        _mouvement(compte.id, "abc"),
    )
    assert rep["applied"] == []
    assert [c["reason"] for c in rep["conflicts"]] == [
        "Cet équipement n'est pas compté en quantité.",
        "delta nul.",
        "delta invalide.",
    ]


async def test_regler_ne_change_pas_la_quantite(db_session, staff):
    eq = await _creer(db_session, staff, depart=37, quantite_attendue=40)
    maj = await update_equipment(
        eq.id,
        EquipmentUpdate(quantite=QuantiteCreate(depart=999, quantite_attendue=45, seuil_alerte=2)),
        staff,
        db_session,
    )
    q = maj.quantite
    assert (q.actuelle, q.quantite_attendue, q.seuil_alerte, q.ecart) == (37, 45, 2, -8)
    # Un autre champ modifié ne touche pas au comptage.
    maj = await update_equipment(eq.id, EquipmentUpdate(nom="XLR"), staff, db_session)
    assert maj.quantite.actuelle == 37


async def test_une_unite_peut_devenir_comptee_et_garde_ses_specs(db_session, staff):
    s = db_session
    cat = Categorie(nom=f"Câbles {uuid.uuid4().hex[:6]}")
    s.add(cat)
    await s.flush()
    champ = ChampSpecification(nom="Section", type=TypeChampSpec.TEXTE, categorie_id=cat.id)
    m = Modele(nom=f"XLR {uuid.uuid4().hex[:6]}", categorie_id=cat.id, poids=0.4)
    s.add_all([champ, m])
    await s.flush()
    s.add(ValeurSpecification(champ_id=champ.id, modele_id=m.id, valeur="0,22 mm²"))
    eq = await create_equipment(EquipmentCreate(nom="XLR", modele_id=m.id), staff, s)

    maj = await update_equipment(
        eq.id, EquipmentUpdate(quantite=QuantiteCreate(depart=12)), staff, s
    )
    assert (maj.modele_id, maj.categorie_id, maj.quantite.actuelle) == (None, cat.id, 12)
    assert (await s.get(Equipment, eq.id)).poids == 0.4
    valeurs = select(ValeurSpecification.valeur).where(ValeurSpecification.equipment_id == eq.id)
    assert (await s.scalars(valeurs)).all() == ["0,22 mm²"]

    # Et redevenir une unité, avec son modèle, dans le même enregistrement.
    maj = await update_equipment(
        eq.id, EquipmentUpdate(quantite=None, modele_id=m.id), staff, s
    )
    assert (maj.modele_id, maj.quantite) == (m.id, None)
    restants = select(func.count()).where(MouvementQuantite.equipment_id == eq.id)
    assert await s.scalar(restants) == 0


async def test_flight_vide_peut_devenir_compte(db_session, staff):
    flight = await create_equipment(
        EquipmentCreate(nom="Flight", est_contenant=True), staff, db_session
    )
    with pytest.raises(HTTPException) as exc:
        await update_equipment(
            flight.id, EquipmentUpdate(quantite=QuantiteCreate()), staff, db_session
        )
    assert exc.value.status_code == 400
    maj = await update_equipment(
        flight.id,
        EquipmentUpdate(est_contenant=False, quantite=QuantiteCreate(depart=40)),
        staff,
        db_session,
    )
    assert (maj.est_contenant, maj.quantite.actuelle) == (False, 40)


async def test_arret_refuse_si_alloue_en_nombre(db_session, staff):
    s = db_session
    eq = await _creer(s, staff, depart=20)
    p = Prestation(nom="Gala", type=TypePrestation.INTERNE)
    s.add(p)
    await s.flush()
    s.add(
        AllocationPresta(
            presta_id=p.id, equipment_id=eq.id, quantite=8, statut=StatutAllocation.PLANIFIE
        )
    )
    await s.flush()
    with pytest.raises(HTTPException) as exc:
        await update_equipment(eq.id, EquipmentUpdate(quantite=None), staff, s)
    assert exc.value.status_code == 409
    assert await s.get(EquipmentQuantite, eq.id) is not None


async def test_accueil_compte_les_stocks_bas_du_parc_actif(client, db_session, staff):
    async def stocks_bas() -> int:
        with surcharger_app(db_session, staff):
            return (await client.get("/api/dashboard")).json()["parc"]["stocks_bas"]

    avant = await stocks_bas()
    await _creer(db_session, staff, depart=2, seuil_alerte=5)
    await _creer(db_session, staff, depart=9, seuil_alerte=5)
    await _creer(db_session, staff, depart=0)  # sans seuil : jamais signalé
    archive = await _creer(db_session, staff, depart=0, seuil_alerte=5)
    (await db_session.get(Equipment, archive.id)).archive = True
    await db_session.flush()
    assert await stocks_bas() == avant + 1
