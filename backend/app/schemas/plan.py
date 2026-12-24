"""Schémas du plan Vectorworks d'une prestation."""

from datetime import datetime

from pydantic import BaseModel, Field, model_validator

from app.models.enums import GenreObjetPlan


class EcartPlan(BaseModel):
    """Ce qu'un nouvel export change pour un type d'objet."""

    genre: GenreObjetPlan
    nom: str
    ajoutes: int
    retires: int
    deplaces: int


class LignePlan(BaseModel):
    """Un type d'objet du plan, face au Parc et à la prestation."""

    genre: GenreObjetPlan
    nom: str
    objets: int
    #: Unités à prévoir : comme `objets`, sauf un écran, compté en dalles.
    prevu: int
    #: Écrans aux dimensions illisibles, absents de `prevu`.
    illisibles: int
    ignore: bool
    #: Vrai si le choix (modèle ou ignorer) a été fait à la main, faux s'il vient d'une règle.
    memorise: bool
    modele_id: int | None
    modele_nom: str | None
    #: Pour le modèle associé : déjà dans la prestation, ajoutable depuis le stock BPM, et
    #: ce qui reste à trouver. Leur somme fait `prevu`.
    deja: int
    a_ajouter: int
    manquant: int
    #: Unités de la prestation au-delà de ce que tout le plan demande.
    en_trop: int
    #: Loueurs qui ont des unités de ce modèle en base : jamais ajoutées d'elles-mêmes.
    loueurs: list[str]


class PlanRead(BaseModel):
    nom_fichier: str
    source: str
    importe_le: datetime
    importe_par: str | None
    #: Sans date de début, la disponibilité ne tient pas compte des autres prestations.
    presta_datee: bool
    lignes: list[LignePlan]
    #: Objets de décor, non listés.
    decor: int
    #: None au premier import, vide si le nouvel export est identique.
    ecarts: list[EcartPlan] | None


class AjoutPlan(BaseModel):
    ajoutes: int
    plan: PlanRead


class CorrespondanceIn(BaseModel):
    """Un modèle, ou ignorer, ou ni l'un ni l'autre pour revenir à la règle automatique."""

    genre: GenreObjetPlan
    # PostgreSQL refuse le caractère nul dans un texte.
    nom: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00]*$")
    modele_id: int | None = None
    ignorer: bool = False

    @model_validator(mode="after")
    def _un_seul_choix(self) -> "CorrespondanceIn":
        if self.ignorer and self.modele_id is not None:
            raise ValueError("Choisir un modèle ou ignorer, pas les deux.")
        return self
