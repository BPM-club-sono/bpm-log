"""Nom court facultatif (24 car. max) des modèles et des équipements."""

import uuid

import pytest
from conftest import make_equipment
from fastapi import HTTPException
from pydantic import ValidationError

from app.models import (
    AllocationPresta,
    EquipmentLocation,
    Fournisseur,
    Membre,
    Modele,
    Prestation,
)
from app.models.enums import StatutAllocation, TypePrestation
from app.routers.equipment import create_equipment, creer_equipements, update_equipment
from app.routers.modeles import create_modele, get_modele, update_modele
from app.routers.prestations import get_prestation
from app.schemas.equipment import (
    EquipmentCreate,
    EquipmentUpdate,
    ModeleCreate,
    ModeleUpdate,
)
from app.services.serie import noms_courts_serie


@pytest.fixture
async def staff(db_session, membre_id) -> Membre:
    return await db_session.get(Membre, membre_id)


def _sfx() -> str:
    return uuid.uuid4().hex[:6]


async def test_modele_crud_nom_court(db_session, staff):
    nom = f"Console grandMA {_sfx()}"
    m = await create_modele(ModeleCreate(nom=nom, nom_court="  grandMA  "), staff, db_session)
    assert m.nom == nom and m.nom_court == "grandMA"
    m = await update_modele(m.id, ModeleUpdate(nom_court="gMA"), staff, db_session)
    assert m.nom_court == "gMA"
    # Absent = inchangé ; vide = effacé.
    m = await update_modele(m.id, ModeleUpdate(marque="MA"), staff, db_session)
    assert m.nom_court == "gMA"
    m = await update_modele(m.id, ModeleUpdate(nom_court="  "), staff, db_session)
    assert m.nom_court is None
    assert (await get_modele(m.id, staff, db_session)).nom_court is None


def test_nom_court_limite_24():
    ModeleCreate(nom="X", nom_court="a" * 24)
    with pytest.raises(ValidationError):
        ModeleCreate(nom="X", nom_court="a" * 25)
    with pytest.raises(ValidationError):
        EquipmentCreate(nom="X", nom_court="a" * 25)
    with pytest.raises(ValidationError):
        EquipmentUpdate(nom_court="a" * 25)
    assert EquipmentCreate(nom="X", nom_court="").nom_court is None


async def test_equipement_crud_nom_court(db_session, staff):
    m = Modele(nom=f"MH-{_sfx()}")
    db_session.add(m)
    await db_session.flush()
    d = await create_equipment(
        EquipmentCreate(nom=f"Lyre {_sfx()}", nom_court="Lyre", modele_id=m.id),
        staff,
        db_session,
    )
    assert d.nom_court == "Lyre"
    d = await update_equipment(d.id, EquipmentUpdate(nom_court="L1"), staff, db_session)
    assert d.nom_court == "L1"
    d = await update_equipment(d.id, EquipmentUpdate(remarque="x"), staff, db_session)
    assert d.nom_court == "L1"
    d = await update_equipment(d.id, EquipmentUpdate(nom_court=None), staff, db_session)
    assert d.nom_court is None


async def test_serie_nom_court_numerote_comme_le_nom(db_session, staff):
    m = Modele(nom=f"MH-{_sfx()}")
    db_session.add(m)
    await db_session.flush()
    base = f"Xtra {_sfx()}"
    eqs = await creer_equipements(
        db_session,
        EquipmentCreate(nom=base, nom_court="Xc", modele_id=m.id, nombre=3),
        staff,
        None,
    )
    assert [e.nom_court for e in eqs] == ["Xc 1", "Xc 2", "Xc 3"]
    # La suite reprend les numéros du nom.
    eqs = await creer_equipements(
        db_session,
        EquipmentCreate(nom=base, nom_court="Xc", modele_id=m.id, nombre=2),
        staff,
        None,
    )
    assert [e.nom_court for e in eqs] == ["Xc 4", "Xc 5"]


async def test_serie_nom_court_trop_long_une_fois_numerote(db_session, staff):
    m = Modele(nom=f"MH-{_sfx()}")
    db_session.add(m)
    await db_session.flush()
    with pytest.raises(HTTPException) as exc:
        await creer_equipements(
            db_session,
            EquipmentCreate(nom=f"Y {_sfx()}", nom_court="a" * 23, modele_id=m.id, nombre=10),
            staff,
            None,
        )
    assert exc.value.status_code == 422
    assert "24" in exc.value.detail


def test_noms_courts_serie_pur():
    assert noms_courts_serie("MH", ["MH 7", "MH 8"], "Mc") == ["Mc 7", "Mc 8"]
    assert noms_courts_serie("MH", ["MH 7"], None) == [None]
    assert noms_courts_serie("MH", ["MH"], "Mc") == ["Mc"]


async def test_allocation_expose_nom_court_et_trigramme(db_session):
    f = Fournisseur(nom=f"Loueur {_sfx()}", code="ZQX")
    m = Modele(nom=f"MH-{_sfx()}", nom_court="MHc")
    db_session.add_all([f, m])
    await db_session.flush()
    eq = await make_equipment(db_session, f"Lyre {_sfx()}", nom_court="Lyre", modele_id=m.id)
    db_session.add(EquipmentLocation(equipment_id=eq.id, fournisseur_id=f.id))
    p = Prestation(nom="P", type=TypePrestation.INTERNE)
    db_session.add(p)
    await db_session.flush()
    db_session.add(
        AllocationPresta(
            presta_id=p.id, equipment_id=eq.id, quantite=1, statut=StatutAllocation.PLANIFIE
        )
    )
    await db_session.flush()
    detail = await get_prestation(p.id, None, db_session)
    a = detail.allocations[0]
    assert a.equipment_nom_court == "Lyre"
    assert a.equipment_modele_nom_court == "MHc"
    assert a.fournisseur_code == "ZQX"


async def test_recherche_par_nom_court(api_import, db_session):
    sfx = _sfx()
    m = Modele(nom=f"Modèle sans rapport {sfx}", nom_court=f"zzm{sfx}")
    db_session.add(m)
    await db_session.flush()
    eq = await make_equipment(
        db_session, f"Objet sans rapport {sfx}", nom_court=f"zze{sfx}", modele_id=m.id
    )
    p = Prestation(nom="P", type=TypePrestation.INTERNE)
    db_session.add(p)
    await db_session.flush()

    r = await api_import.get("/equipments", params={"q": f"zze{sfx}"})
    assert [e["id"] for e in r.json()] == [eq.id]
    assert r.json()[0]["nom_court"] == f"zze{sfx}"
    r = await api_import.get("/modeles", params={"q": f"zzm{sfx}"})
    assert [e["id"] for e in r.json()] == [m.id]
    r = await api_import.get(f"/prestations/{p.id}/modeles", params={"q": f"zzm{sfx}"})
    assert [e["modele_id"] for e in r.json()] == [m.id]
    assert r.json()[0]["nom_court"] == f"zzm{sfx}"
