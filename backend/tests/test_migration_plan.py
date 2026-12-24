"""Migration 0021 sur une base jetable : « ignoré » devient explicite, aller et retour."""

import asyncpg
from test_migration_quantite import _alembic, _lire, base  # noqa: F401

_AVANT = """
INSERT INTO modeles (id, nom) VALUES (1, 'Lyre');
INSERT INTO correspondances_plan (genre, nom, modele_id) VALUES
  ('projecteur', 'associée', 1), ('projecteur', 'ignorée', NULL);
"""


async def _choix(dsn: str, colonnes: str) -> list[tuple]:
    return await _lire(dsn, f"SELECT nom, {colonnes} FROM correspondances_plan ORDER BY nom")


async def test_conversion_des_ignores_aller_et_retour(base):  # noqa: F811
    _alembic(base, "upgrade", "0020_catalogue_fournisseur")
    db = await asyncpg.connect(base)
    await db.execute(_AVANT)
    await db.close()

    _alembic(base, "upgrade", "0021_choix_fournisseur_plan")
    assert await _choix(base, "modele_id, ignore") == [
        ("associée", 1, False),
        ("ignorée", None, True),
    ]
    # Ce que le nouveau schéma permet et pas l'ancien : un loueur seul, un ignoré qui garde
    # son modèle.
    db = await asyncpg.connect(base)
    await db.execute("INSERT INTO fournisseurs (id, nom) VALUES (1, 'L')")
    await db.execute(
        "INSERT INTO correspondances_plan (genre, nom, fournisseur_id) "
        "VALUES ('pont', 'libre', 1)"
    )
    await db.execute("UPDATE correspondances_plan SET modele_id = 1 WHERE nom = 'ignorée'")
    await db.close()

    _alembic(base, "downgrade", "0020_catalogue_fournisseur")
    assert await _choix(base, "modele_id") == [("associée", 1), ("ignorée", None)]

    _alembic(base, "upgrade", "0021_choix_fournisseur_plan")
    assert await _choix(base, "ignore") == [("associée", False), ("ignorée", True)]
