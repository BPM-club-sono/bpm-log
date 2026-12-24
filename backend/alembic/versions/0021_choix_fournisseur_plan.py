"""Plan : choix du loueur retenus, « ignoré » explicite, répartition BPM / loueur.

Revision ID: 0021_choix_fournisseur_plan
Revises: 0020_catalogue_fournisseur
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0021_choix_fournisseur_plan"
down_revision = "0020_catalogue_fournisseur"
branch_labels = None
depends_on = None

_GENRES = ("pont", "projecteur", "ecran", "praticable", "son", "decor", "autre")
_FK_MODELE = "correspondances_plan_modele_id_fkey"
_REFERENCES = (
    ("fournisseur_id", "fournisseurs"),
    ("article_id", "articles_fournisseur"),
    ("declinaison_id", "declinaisons_article"),
)


def _lier_modele(ondelete: str) -> None:
    op.drop_constraint(_FK_MODELE, "correspondances_plan", type_="foreignkey")
    op.create_foreign_key(
        _FK_MODELE, "correspondances_plan", "modeles", ["modele_id"], ["id"], ondelete=ondelete
    )


def upgrade() -> None:
    op.add_column(
        "correspondances_plan",
        sa.Column("ignore", sa.Boolean(), server_default="false", nullable=False),
    )
    op.execute("UPDATE correspondances_plan SET ignore = true WHERE modele_id IS NULL")
    for colonne, table in _REFERENCES:
        op.add_column(
            "correspondances_plan",
            sa.Column(colonne, sa.Integer(), sa.ForeignKey(f"{table}.id", ondelete="SET NULL")),
        )
    # Supprimer un modèle ne doit plus emporter le choix du loueur.
    _lier_modele("SET NULL")

    op.create_table(
        "repartitions_plan",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "presta_id",
            sa.Integer(),
            sa.ForeignKey("prestations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "genre",
            postgresql.ENUM(*_GENRES, name="genre_objet_plan", create_type=False),
            nullable=False,
        ),
        sa.Column("nom", sa.String(200), nullable=False),
        sa.Column("prevu", sa.Integer(), nullable=False),
        sa.Column("bpm", sa.Integer()),
        sa.UniqueConstraint("presta_id", "genre", "nom"),
    )


def downgrade() -> None:
    op.drop_table("repartitions_plan")
    # L'ancien schéma lit « modèle NULL » comme « ignoré » : un type ignoré perd son modèle,
    # et une ligne qui ne retenait qu'un loueur disparaît.
    op.execute("DELETE FROM correspondances_plan WHERE modele_id IS NULL AND NOT ignore")
    op.execute("UPDATE correspondances_plan SET modele_id = NULL WHERE ignore")
    _lier_modele("CASCADE")
    for colonne, _ in (*_REFERENCES, ("ignore", None)):
        op.drop_column("correspondances_plan", colonne)
