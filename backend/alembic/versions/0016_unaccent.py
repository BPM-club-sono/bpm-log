"""Extension `unaccent` : recherche insensible aux accents (`services/recherche.py`).

Revision ID: 0016_unaccent
Revises: 0015_categories_arbre
"""

from alembic import op

revision = "0016_unaccent"
down_revision = "0015_categories_arbre"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")


def downgrade() -> None:
    op.execute("DROP EXTENSION IF EXISTS unaccent")
