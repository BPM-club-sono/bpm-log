"""Catalogue en ligne des fournisseurs : articles, déclinaisons, liens vers les modèles.

Revision ID: 0020_catalogue_fournisseur
Revises: 0019_plan_mvr
"""

import sqlalchemy as sa

from alembic import op

revision = "0020_catalogue_fournisseur"
down_revision = "0019_plan_mvr"
branch_labels = None
depends_on = None


def _date(nom: str, **kw) -> sa.Column:
    return sa.Column(nom, sa.DateTime(timezone=True), **kw)


def _fk(nom: str, cible: str, ondelete: str = "CASCADE", **kw) -> sa.Column:
    return sa.Column(nom, sa.Integer(), sa.ForeignKey(cible, ondelete=ondelete), **kw)


def upgrade() -> None:
    op.add_column("fournisseurs", sa.Column("catalogue", sa.String(30)))
    op.execute("UPDATE fournisseurs SET catalogue = 'impact' WHERE lower(trim(nom)) = 'impact'")
    op.add_column("modeles", sa.Column("description", sa.Text()))

    op.create_table(
        "articles_fournisseur",
        sa.Column("id", sa.Integer(), primary_key=True),
        _fk("fournisseur_id", "fournisseurs.id", nullable=False),
        sa.Column("ref_externe", sa.String(40), nullable=False),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("nom", sa.String(300), nullable=False),
        sa.Column("marque", sa.String(120)),
        sa.Column("sous_titre", sa.String(300)),
        sa.Column("description", sa.Text()),
        sa.Column("infos", sa.Text()),
        sa.Column("rubrique", sa.String(300)),
        sa.Column("poids", sa.Numeric(8, 2)),
        sa.Column("longueur", sa.Numeric(8, 1)),
        sa.Column("largeur", sa.Numeric(8, 1)),
        sa.Column("hauteur", sa.Numeric(8, 1)),
        _date("modifie_le"),
        _date("lu_le", server_default=sa.func.now(), nullable=False),
        _date("retire_le"),
        sa.UniqueConstraint("fournisseur_id", "ref_externe"),
    )
    op.create_table(
        "declinaisons_article",
        sa.Column("id", sa.Integer(), primary_key=True),
        _fk("article_id", "articles_fournisseur.id", nullable=False),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("libelle", sa.String(120), nullable=False),
        _date("retire_le"),
        sa.UniqueConstraint("article_id", "code"),
    )
    op.create_table(
        "references_fournisseur",
        sa.Column("id", sa.Integer(), primary_key=True),
        _fk("modele_id", "modeles.id", nullable=False),
        _fk("fournisseur_id", "fournisseurs.id", nullable=False),
        _fk("article_id", "articles_fournisseur.id", nullable=False),
        _fk("declinaison_id", "declinaisons_article.id", ondelete="SET NULL"),
        sa.UniqueConstraint("modele_id", "fournisseur_id"),
    )
    op.create_index(
        "ix_references_fournisseur_article_id", "references_fournisseur", ["article_id"]
    )
    op.create_table(
        "etats_catalogue",
        _fk("fournisseur_id", "fournisseurs.id", primary_key=True),
        _date("debut"),
        _date("fin"),
        _date("dernier_succes"),
        sa.Column("nb_a_lire", sa.Integer(), server_default="0", nullable=False),
        sa.Column("nb_lus", sa.Integer(), server_default="0", nullable=False),
        sa.Column("erreur", sa.Text()),
        sa.Column("alerte_envoyee", sa.Boolean(), server_default="false", nullable=False),
    )


def downgrade() -> None:
    op.drop_table("etats_catalogue")
    op.drop_table("references_fournisseur")
    op.drop_table("declinaisons_article")
    op.drop_table("articles_fournisseur")
    op.drop_column("modeles", "description")
    op.drop_column("fournisseurs", "catalogue")
