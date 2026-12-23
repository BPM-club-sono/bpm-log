"""Test de l'expansion d'un contenant à l'allocation (inclure_contenu).

Session non commitée (rollback en teardown).
"""

from conftest import make_equipment

from app.models import Equipment, EquipmentQuantite
from app.routers.prestations import _unites_descendantes


async def _mk_eq(session, nom: str, **kw) -> Equipment:
    return await make_equipment(session, nom, **kw)


async def test_descendants_excluent_le_materiel_compte(db_session):
    session = db_session
    flight = await _mk_eq(session, "Flight Test")
    lyre1 = await _mk_eq(session, "Lyre 1", contenant_id=flight.id)
    lyre2 = await _mk_eq(session, "Lyre 2", contenant_id=flight.id)
    # Du matériel compté rangé dans la caisse ne doit PAS être alloué en quantite=1.
    gaffer = await _mk_eq(session, "Gaffer", contenant_id=flight.id)
    session.add(EquipmentQuantite(equipment_id=gaffer.id))
    await session.flush()
    # Sous-contenant imbriqué : ses items doivent remonter (récursif).
    sous = await _mk_eq(session, "Sous-flight", contenant_id=flight.id)
    cable = await _mk_eq(session, "Câble", contenant_id=sous.id)

    ids = set(await _unites_descendantes(session, flight.id))
    assert lyre1.id in ids
    assert lyre2.id in ids
    assert sous.id in ids
    assert cable.id in ids  # descendant imbriqué
    assert gaffer.id not in ids  # compté : exclu
