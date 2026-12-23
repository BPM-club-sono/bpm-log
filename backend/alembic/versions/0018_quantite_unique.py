"""Un seul comptage : vrac et consommables deviennent « compté en quantité ».

Tout équipement est désormais standard. Celui qu'on compte a une ligne dans
`equipments_quantite` (nombre attendu, seuil d'alerte, unité, tous facultatifs), et sa
quantité actuelle est la somme de ses `mouvements_quantite`, départ compris.

- Vrac : `quantite_theorique` devient le nombre attendu ET un mouvement de départ ; les
  constats existants suivent. La quantité affichée ne change pas.
- Consommable : `stock_actuel` devient un mouvement de départ, le seuil et l'unité suivent.
- Les verrous d'inventaire (2 h de vie) disparaissent : des mouvements qui s'additionnent
  n'en ont pas besoin, et ils empêchaient de compter hors ligne.

Le retour arrière garde les quantités. Il perd ce que l'ancien modèle ne sait pas dire :
l'historique des ex-consommables, et le seuil d'un article qui a aussi un nombre attendu.

Revision ID: 0018_quantite_unique
Revises: 0017_nom_court
"""

import sqlalchemy as sa

from alembic import op

revision = "0018_quantite_unique"
down_revision = "0017_nom_court"
branch_labels = None
depends_on = None

_DEPART = "Quantité de départ"
_REPRISE = "Reprise (retour arrière)"


def upgrade() -> None:
    op.create_table(
        "equipments_quantite",
        sa.Column(
            "equipment_id", sa.Integer(), sa.ForeignKey("equipments.id"), primary_key=True
        ),
        sa.Column("quantite_attendue", sa.Integer(), nullable=True),
        sa.Column("seuil_alerte", sa.Integer(), nullable=True),
        sa.Column("unite", sa.String(40), nullable=True),
        sa.CheckConstraint("quantite_attendue >= 0", name="ck_equipments_quantite_attendue"),
        sa.CheckConstraint("seuil_alerte >= 0", name="ck_equipments_quantite_seuil"),
    )
    op.create_table(
        "mouvements_quantite",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "equipment_id",
            sa.Integer(),
            sa.ForeignKey("equipments_quantite.equipment_id", ondelete="CASCADE"),
            nullable=False,
        ),
        # NULL : quantité reprise d'un équipement dont on ignore l'auteur.
        sa.Column("membre_id", sa.Integer(), sa.ForeignKey("membres.id"), nullable=True),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("presta_id", sa.Integer(), sa.ForeignKey("prestations.id"), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "date", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_mouvements_quantite_equipment_id", "mouvements_quantite", ["equipment_id"])

    # GREATEST : l'ancien modèle n'interdisait pas un nombre ou un seuil négatif.
    op.execute(
        """
        INSERT INTO equipments_quantite (equipment_id, quantite_attendue)
        SELECT equipment_id, GREATEST(quantite_theorique, 0) FROM equipments_vrac
        """
    )
    # Rien n'interdisait en base d'être à la fois vrac et consommable : le stock du
    # second s'ajoute alors au premier au lieu de faire échouer la migration.
    op.execute(
        """
        INSERT INTO equipments_quantite (equipment_id, seuil_alerte, unite)
        SELECT equipment_id, GREATEST(seuil_alerte, 0), unite FROM equipments_consommable
        ON CONFLICT (equipment_id) DO UPDATE
        SET seuil_alerte = EXCLUDED.seuil_alerte, unite = EXCLUDED.unite
        """
    )
    for table, colonne in (
        ("equipments_vrac", "quantite_theorique"),
        ("equipments_consommable", "stock_actuel"),
    ):
        op.execute(
            sa.text(
                f"""
                INSERT INTO mouvements_quantite (equipment_id, membre_id, delta, note, date)
                SELECT e.id, e.created_by_membre_id, q.{colonne}, :note,
                       COALESCE(e.created_at, now())
                FROM {table} q JOIN equipments e ON e.id = q.equipment_id
                WHERE q.{colonne} <> 0
                """
            ).bindparams(note=_DEPART)
        )
    op.execute(
        """
        INSERT INTO mouvements_quantite (equipment_id, membre_id, delta, presta_id, note, date)
        SELECT equipment_id, membre_id, delta, presta_id, note, COALESCE(date, now())
        FROM inventaires_vrac ORDER BY id
        """
    )

    op.drop_table("inventory_locks")
    op.drop_table("inventaires_vrac")
    op.drop_table("equipments_consommable")
    op.drop_table("equipments_vrac")
    op.execute("ALTER TYPE type_action_scan RENAME VALUE 'Inventaire_Vrac' TO 'Comptage'")


def downgrade() -> None:
    op.execute("ALTER TYPE type_action_scan RENAME VALUE 'Comptage' TO 'Inventaire_Vrac'")
    op.create_table(
        "equipments_vrac",
        sa.Column(
            "equipment_id", sa.Integer(), sa.ForeignKey("equipments.id"), primary_key=True
        ),
        sa.Column("quantite_theorique", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "equipments_consommable",
        sa.Column(
            "equipment_id", sa.Integer(), sa.ForeignKey("equipments.id"), primary_key=True
        ),
        sa.Column("stock_actuel", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("seuil_alerte", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unite", sa.String(40), nullable=True),
    )
    op.create_table(
        "inventaires_vrac",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "equipment_id",
            sa.Integer(),
            sa.ForeignKey("equipments_vrac.equipment_id"),
            nullable=False,
        ),
        sa.Column("membre_id", sa.Integer(), sa.ForeignKey("membres.id"), nullable=False),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("presta_id", sa.Integer(), sa.ForeignKey("prestations.id"), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("date", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_inventaires_vrac_equipment_id", "inventaires_vrac", ["equipment_id"])
    op.create_table(
        "inventory_locks",
        sa.Column(
            "equipment_id",
            sa.Integer(),
            sa.ForeignKey("equipments_vrac.equipment_id"),
            primary_key=True,
        ),
        sa.Column("membre_id", sa.Integer(), sa.ForeignKey("membres.id"), nullable=False),
        sa.Column("acquired_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )

    # Un nombre attendu fait un vrac ; sans lui, c'est un consommable.
    op.execute(
        """
        INSERT INTO equipments_vrac (equipment_id, quantite_theorique)
        SELECT equipment_id, quantite_attendue FROM equipments_quantite
        WHERE quantite_attendue IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO equipments_consommable (equipment_id, stock_actuel, seuil_alerte, unite)
        SELECT q.equipment_id,
               GREATEST(COALESCE((SELECT sum(m.delta) FROM mouvements_quantite m
                                  WHERE m.equipment_id = q.equipment_id), 0), 0),
               COALESCE(q.seuil_alerte, 0), q.unite
        FROM equipments_quantite q WHERE q.quantite_attendue IS NULL
        """
    )
    op.execute(
        sa.text(
            """
            INSERT INTO inventaires_vrac (equipment_id, membre_id, delta, presta_id, note, date)
            SELECT m.equipment_id, m.membre_id, m.delta, m.presta_id, m.note, m.date
            FROM mouvements_quantite m JOIN equipments_vrac v ON v.equipment_id = m.equipment_id
            WHERE m.membre_id IS NOT NULL AND m.note IS DISTINCT FROM :note
            ORDER BY m.id
            """
        ).bindparams(note=_DEPART)
    )
    # Vrac = théorique + Σ constats : une ligne d'écart rattrape ce que le départ disait
    # de différent. `inventaires_vrac.membre_id` est obligatoire : à défaut d'auteur connu,
    # le plus ancien membre.
    op.execute(
        sa.text(
            """
            INSERT INTO inventaires_vrac (equipment_id, membre_id, delta, note)
            SELECT v.equipment_id,
                   COALESCE(e.created_by_membre_id, (SELECT min(id) FROM membres)),
                   r.ecart, :note
            FROM equipments_vrac v
            JOIN equipments e ON e.id = v.equipment_id
            CROSS JOIN LATERAL (
                SELECT COALESCE((SELECT sum(delta) FROM mouvements_quantite
                                 WHERE equipment_id = v.equipment_id), 0)
                       - v.quantite_theorique
                       - COALESCE((SELECT sum(delta) FROM inventaires_vrac
                                   WHERE equipment_id = v.equipment_id), 0) AS ecart
            ) r
            WHERE r.ecart <> 0
            """
        ).bindparams(note=_REPRISE)
    )
    op.drop_table("mouvements_quantite")
    op.drop_table("equipments_quantite")
