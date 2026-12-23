"""Migration 0018 sur une base jetable : aller, retour, aller. Aucune quantité ne bouge."""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import asyncpg
import pytest

from app.config import settings

RACINE = Path(__file__).parent.parent
_DSN = settings.database_url.replace("+asyncpg", "")

_AVANT = """
INSERT INTO membres (id, nom, email, role) VALUES (1, 'A', 'a@bpm.example', 'Staff'),
                                                  (2, 'B', 'b@bpm.example', 'Tech');
INSERT INTO equipments (id, barcode_uid, nom, statut_actuel, created_by_membre_id, archive) VALUES
  (1, 'BPM-000001', 'Flight XLR',  'Fonctionnel', 1,    false),
  (2, 'BPM-000002', 'Flight neuf', 'Fonctionnel', NULL, false),
  (3, 'BPM-000003', 'Barnier',     'Fonctionnel', 2,    false),
  (4, 'BPM-000004', 'Piles',       'Fonctionnel', NULL, false),
  (5, 'BPM-000005', 'Lyre',        'Fonctionnel', 1,    false);
INSERT INTO equipments_vrac VALUES (1, 40), (2, 0);
INSERT INTO inventaires_vrac (equipment_id, membre_id, delta, note, date) VALUES
  (1, 2, -5, 'après gala', '2026-11-02'), (1, 1, 2, NULL, NULL);
INSERT INTO inventory_locks VALUES (1, 1, now(), now() + interval '2 hours');
INSERT INTO equipments_consommable VALUES (3, 2, 5, 'rouleau'), (4, 0, 0, NULL);
INSERT INTO logs_scans (uuid_client, equipment_id, membre_id, type_action) VALUES
  (gen_random_uuid(), 1, 2, 'Inventaire_Vrac');
"""

_ANCIEN = """
SELECT v.equipment_id, 'vrac', v.quantite_theorique,
       v.quantite_theorique + COALESCE((SELECT sum(delta)::int FROM inventaires_vrac i
                                        WHERE i.equipment_id = v.equipment_id), 0), NULL
FROM equipments_vrac v
UNION ALL
SELECT equipment_id, 'conso', seuil_alerte, stock_actuel, unite FROM equipments_consommable
ORDER BY 1
"""

_NOUVEAU = """
SELECT q.equipment_id, q.quantite_attendue, q.seuil_alerte, q.unite,
       COALESCE(sum(m.delta), 0)::int
FROM equipments_quantite q LEFT JOIN mouvements_quantite m USING (equipment_id)
GROUP BY q.equipment_id ORDER BY 1
"""


@pytest.fixture
async def base():
    nom = f"bpm_migration_{uuid.uuid4().hex[:8]}"
    admin = await asyncpg.connect(_DSN)
    await admin.execute(f'CREATE DATABASE "{nom}"')
    try:
        yield _DSN.rsplit("/", 1)[0] + f"/{nom}"
    finally:
        await admin.execute(f'DROP DATABASE "{nom}" WITH (FORCE)')
        await admin.close()


def _alembic(dsn: str, *args: str) -> None:
    env = os.environ | {"DATABASE_URL": dsn.replace("postgresql://", "postgresql+asyncpg://")}
    rep = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=RACINE,
        env=env,
        capture_output=True,
        text=True,
    )
    assert rep.returncode == 0, rep.stderr


async def _lire(dsn: str, sql: str) -> list[tuple]:
    db = await asyncpg.connect(dsn)
    try:
        return [tuple(r) for r in await db.fetch(sql)]
    finally:
        await db.close()


async def test_aller_retour_sans_perdre_une_quantite(base):
    _alembic(base, "upgrade", "0017_nom_court")
    db = await asyncpg.connect(base)
    await db.execute(_AVANT)
    await db.close()
    ancien = await _lire(base, _ANCIEN)

    _alembic(base, "upgrade", "0018_quantite_unique")
    attendu = [
        (1, 40, None, None, 37),
        (2, 0, None, None, 0),
        (3, None, 5, "rouleau", 2),
        (4, None, 0, None, 0),
    ]
    assert await _lire(base, _NOUVEAU) == attendu
    assert await _lire(
        base,
        "SELECT delta, membre_id, note FROM mouvements_quantite "
        "WHERE equipment_id = 1 ORDER BY id",
    ) == [(40, 1, "Quantité de départ"), (-5, 2, "après gala"), (2, 1, None)]
    assert await _lire(base, "SELECT type_action::text FROM logs_scans") == [("Comptage",)]

    # Un article compté après la migration doit aussi survivre au retour.
    db = await asyncpg.connect(base)
    await db.execute("INSERT INTO equipments_quantite VALUES (5, 10, NULL, NULL)")
    await db.execute("INSERT INTO mouvements_quantite (equipment_id, delta) VALUES (5, 7)")
    await db.close()

    _alembic(base, "downgrade", "0017_nom_court")
    assert await _lire(base, _ANCIEN) == [*ancien, (5, "vrac", 10, 7, None)]
    assert await _lire(base, "SELECT type_action::text FROM logs_scans") == [("Inventaire_Vrac",)]

    _alembic(base, "upgrade", "0018_quantite_unique")
    assert await _lire(base, _NOUVEAU) == [*attendu, (5, 10, None, None, 7)]
