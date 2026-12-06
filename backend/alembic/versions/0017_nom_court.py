"""Nom court facultatif (24 car. max) des modèles et des équipements, pour les listes.

Revision ID: 0017_nom_court
Revises: 0016_unaccent
"""

import sqlalchemy as sa

from alembic import op

revision = "0017_nom_court"
down_revision = "0016_unaccent"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("modeles", sa.Column("nom_court", sa.String(24), nullable=True))
    op.add_column("equipments", sa.Column("nom_court", sa.String(24), nullable=True))


def downgrade() -> None:
    op.drop_column("equipments", "nom_court")
    op.drop_column("modeles", "nom_court")
