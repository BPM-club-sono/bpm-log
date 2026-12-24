"""Schémas des catalogues en ligne des fournisseurs."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.equipment import NomModele


class LecteurRead(BaseModel):
    cle: str
    nom: str


class EtatCatalogueRead(BaseModel):
    fournisseur_id: int
    catalogue: str | None
    sync_active: bool
    en_cours: bool
    debut: datetime | None = None
    fin: datetime | None = None
    dernier_succes: datetime | None = None
    nb_a_lire: int = 0
    nb_lus: int = 0
    erreur: str | None = None
    nb_articles: int = 0


class ArticleResume(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    fournisseur_id: int
    nom: str
    marque: str | None
    sous_titre: str | None
    rubrique: str | None
    retire_le: datetime | None


class ArticlesPage(BaseModel):
    total: int
    articles: list[ArticleResume]


class DeclinaisonRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    libelle: str
    retire_le: datetime | None


class ModeleLie(BaseModel):
    modele_id: int
    modele_nom: str
    declinaison_id: int | None


class ArticleDetail(ArticleResume):
    fournisseur_nom: str
    url: str
    description: str | None
    infos: str | None
    poids: float | None
    longueur: float | None
    largeur: float | None
    hauteur: float | None
    lu_le: datetime
    declinaisons: list[DeclinaisonRead] = []
    modeles: list[ModeleLie] = []


class ReferenceRead(BaseModel):
    fournisseur_id: int
    fournisseur_nom: str
    article_id: int
    article_nom: str
    url: str
    retire_le: datetime | None
    declinaison_id: int | None = None
    declinaison_code: str | None = None
    declinaison_libelle: str | None = None


class ReferenceCreate(BaseModel):
    article_id: int
    declinaison_id: int | None = None


class ModeleDepuisArticle(BaseModel):
    # Absent : le nom de l'article, suivi de la déclinaison choisie.
    nom: NomModele | None = None
    categorie_id: int | None = None
    declinaison_id: int | None = None
