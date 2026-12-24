"""Plan Vectorworks (MVR) d'une prestation : plan, objets, correspondances avec le Parc.

Revision ID: 0019_plan_mvr
Revises: 0018_quantite_unique
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0019_plan_mvr"
down_revision = "0018_quantite_unique"
branch_labels = None
depends_on = None

_GENRES = ("pont", "projecteur", "ecran", "praticable", "son", "decor", "autre")


def upgrade() -> None:
    genre = postgresql.ENUM(*_GENRES, name="genre_objet_plan", create_type=False)
    genre.create(op.get_bind())

    op.create_table(
        "plans_mvr",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "presta_id",
            sa.Integer(),
            sa.ForeignKey("prestations.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("nom_fichier", sa.String(255), nullable=False),
        sa.Column("chemin", sa.String(80), nullable=False),
        sa.Column("source", sa.String(120), nullable=False),
        sa.Column("importe_par_membre_id", sa.Integer(), sa.ForeignKey("membres.id")),
        sa.Column(
            "importe_le", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("ecarts", postgresql.JSONB()),
    )
    op.create_table(
        "objets_plan",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "plan_id",
            sa.Integer(),
            sa.ForeignKey("plans_mvr.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("uuid", sa.String(64), nullable=False),
        sa.Column("genre", genre, nullable=False),
        sa.Column("nom", sa.String(200), nullable=False),
        sa.Column("quantite", sa.Integer(), nullable=False),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("z", sa.Float(), nullable=False),
        sa.UniqueConstraint("plan_id", "uuid"),
    )
    op.create_table(
        "correspondances_plan",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("genre", genre, nullable=False),
        sa.Column("nom", sa.String(200), nullable=False),
        sa.Column("modele_id", sa.Integer(), sa.ForeignKey("modeles.id", ondelete="CASCADE")),
        sa.UniqueConstraint("genre", "nom"),
    )
    op.create_index("ix_correspondances_plan_modele_id", "correspondances_plan", ["modele_id"])


def downgrade() -> None:
    op.drop_table("correspondances_plan")
    op.drop_table("objets_plan")
    op.drop_table("plans_mvr")
    op.execute("DROP TYPE genre_objet_plan")
