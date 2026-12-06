"""Recherche insensible aux accents, à la casse et à l'ordre des mots (3 endpoints)."""

import uuid

import pytest
from conftest import make_equipment

from app.models import Modele, Prestation
from app.models.enums import TypePrestation
from app.services.recherche import normaliser


def _sfx() -> str:
    return uuid.uuid4().hex[:8]


def test_normaliser():
    assert normaliser("  Adaptateur  PC16 MÂLE / 1 × Powercon ŒUVRE Æ ") == (
        "adaptateur pc16 male / 1 x powercon oeuvre ae"
    )


@pytest.fixture
async def donnees(db_session):
    sfx = _sfx()
    nom = f"Adaptateur PC16 mâle {sfx} / 1 × Powercon 3 m"
    m = Modele(nom=nom, marque="Néutrik")
    autre = Modele(nom=f"Cable XLR {sfx} 100%_x", marque="Autre")
    db_session.add_all([m, autre])
    await db_session.flush()
    eq = await make_equipment(db_session, f"Élément Été {sfx}", modele_id=m.id)
    presta = Prestation(nom=f"P {sfx}", type=TypePrestation.INTERNE)
    db_session.add(presta)
    await db_session.flush()
    return sfx, m, autre, eq, presta


async def _equipements(api, q):
    r = await api.get("/equipments", params={"q": q})
    assert r.status_code == 200
    return {e["id"] for e in r.json()}


async def _modeles(api, q):
    r = await api.get("/modeles", params={"q": q})
    assert r.status_code == 200
    return {e["id"] for e in r.json()}


async def _modeles_presta(api, presta, q):
    r = await api.get(f"/prestations/{presta.id}/modeles", params={"q": q})
    assert r.status_code == 200
    return {e["modele_id"] if "modele_id" in e else e["id"] for e in r.json()}


async def test_modeles_accents_casse_ordre(api_import, donnees):
    sfx, m, _autre, _eq, _p = donnees
    for q in (
        f"adaptateur pc16 male {sfx}",
        f"{sfx} MALE PC16 ADAPTATEUR",
        f"powercon 1 x {sfx}",
        f"1 × {sfx}",
        f"neutrik {sfx}",  # accent dans la donnée seulement
        f"NÉUTRIK mâle {sfx}",  # accents dans la requête
    ):
        assert m.id in await _modeles(api_import, q), q


async def test_modeles_mot_absent(api_import, donnees):
    sfx, m, *_ = donnees
    assert m.id not in await _modeles(api_import, f"adaptateur {sfx} inexistant")


async def test_modeles_jokers_litteraux(api_import, donnees):
    sfx, m, autre, *_ = donnees
    assert await _modeles(api_import, f"{sfx} 100%_x") == {autre.id}
    assert await _modeles(api_import, f"{sfx} 100%") == {autre.id}
    # `_` ne doit pas jouer le rôle de « un caractère quelconque »
    assert await _modeles(api_import, f"{sfx} 100%_y") == set()
    assert await _modeles(api_import, f"{sfx} %") == {autre.id}


async def test_equipements(api_import, donnees):
    sfx, m, _a, eq, _p = donnees
    for q in (
        f"element ete {sfx}",
        f"ETE {sfx} ELEMENT",
        f"éLéMeNt {sfx}",
        f"pc16 male {sfx}",  # via le nom du modèle
        eq.barcode_uid.lower(),
    ):
        assert eq.id in await _equipements(api_import, q), q
    assert eq.id not in await _equipements(api_import, f"element {sfx} absent")
    assert await _equipements(api_import, f"{sfx} 100%_x") == set()


async def test_modeles_presta(api_import, donnees):
    sfx, m, autre, _eq, presta = donnees
    ids = await _modeles_presta(api_import, presta, f"MALE pc16 neutrik {sfx}")
    assert ids == {m.id}
    assert await _modeles_presta(api_import, presta, f"{sfx} 100%_x") == {autre.id}
    assert await _modeles_presta(api_import, presta, f"{sfx} zzz") == set()
