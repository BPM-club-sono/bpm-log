"""Schémas du plan Vectorworks d'une prestation."""

from datetime import date, datetime
from typing import Annotated

from pydantic import BaseModel, Field, model_validator

from app.models.enums import GenreObjetPlan
from app.services.propositions import Confiance, Motif


class EcartPlan(BaseModel):
    """Ce qu'un nouvel export change pour un type d'objet."""

    genre: GenreObjetPlan
    nom: str
    ajoutes: int
    retires: int
    deplaces: int


class ReferencePlan(BaseModel):
    """Une référence chez un loueur. `article_id` nul : ligne libre, sous le nom du plan."""

    fournisseur_id: int
    fournisseur_nom: str
    article_id: int | None = None
    article_nom: str | None = None
    marque: str | None = None
    declinaison_id: int | None = None
    declinaison_code: str | None = None
    declinaison_libelle: str | None = None
    url: str | None = None
    rubrique: str | None = None
    #: Nuls pour une référence choisie à la main qu'aucune règle ne propose.
    confiance: Confiance | None = None
    motif: Motif | None = None
    #: Disparue du catalogue du loueur depuis qu'on l'a retenue.
    retiree: bool = False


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
    #: Répartition : BPM (`deja` + `a_ajouter`), déjà loué dans la prestation, et le reste
    #: à demander à un loueur. Leur somme fait `prevu`.
    bpm: int
    #: Le plus que BPM puisse fournir à ce type.
    bpm_max: int
    #: Unités du modèle que BPM possède, libres ou non.
    bpm_parc: int
    deja: int
    a_ajouter: int
    loue: int
    a_louer: int
    #: Unités de la prestation au-delà de ce que tout le plan demande.
    en_trop: int
    #: Loueurs qui ont des unités de ce modèle en base : jamais ajoutées d'elles-mêmes.
    loueurs: list[str]
    #: Répartition saisie à la main ; « périmée » si un nouvel export l'a annulée.
    repartition_manuelle: bool = False
    repartition_perimee: bool = False
    #: Référence retenue : choisie à la main, sinon la première « sûre ».
    reference: ReferencePlan | None = None
    reference_choisie: bool = False
    propositions: list[ReferencePlan] = []
    #: Des pièces à louer et aucune référence retenue, ou une référence retirée.
    a_choisir: bool = False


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
    #: Aucun produit de loueur à proposer.
    catalogue_vide: bool


class AjoutPlan(BaseModel):
    ajoutes: int
    plan: PlanRead


# PostgreSQL refuse le caractère nul dans un texte.
NomType = Annotated[str, Field(min_length=1, max_length=200, pattern=r"^[^\x00]*$")]


class ReferenceIn(BaseModel):
    """Sans article : ligne libre chez ce fournisseur."""

    fournisseur_id: int
    article_id: int | None = None
    declinaison_id: int | None = None


class CorrespondanceIn(BaseModel):
    """Seuls les champs envoyés changent : `null` rend ce côté à la règle automatique.
    Aucun champ envoyé : tout ce qui était retenu pour ce type est oublié."""

    genre: GenreObjetPlan
    nom: NomType
    modele_id: int | None = None
    ignorer: bool = False
    reference: ReferenceIn | None = None

    @model_validator(mode="after")
    def _un_seul_choix(self) -> "CorrespondanceIn":
        if self.ignorer and self.modele_id is not None:
            raise ValueError("Choisir un modèle ou ignorer, pas les deux.")
        return self


class RepartitionIn(BaseModel):
    """Quantité prise chez BPM ; `null` pour revenir au calcul automatique."""

    genre: GenreObjetPlan
    nom: NomType
    bpm: int | None = Field(ge=0)


class ArticleDemande(BaseModel):
    nom: str
    declinaison: str | None
    #: Nul quand le loueur n'en publie pas.
    code: str | None
    url: str | None
    quantite: int


class RubriqueDemande(BaseModel):
    nom: str
    articles: list[ArticleDemande]


class LigneLibre(BaseModel):
    """Une pièce sans fiche chez le loueur, sous son nom au plan."""

    genre: GenreObjetPlan
    nom: str
    quantite: int


class ReferenceRetiree(BaseModel):
    nom: str
    quantite: int


class DemandeRead(BaseModel):
    """Ce qu'on demande à un loueur de chiffrer. Calculée à chaque lecture."""

    prestation: str
    date_debut: date | None
    date_fin: date | None
    responsable: str | None
    fournisseur: str
    contact: str | None
    rubriques: list[RubriqueDemande]
    libres: list[LigneLibre]
    #: Retenues chez ce loueur puis retirées de son catalogue : hors de la demande.
    retirees: list[ReferenceRetiree]
    #: Pièces encore à choisir, tous loueurs confondus.
    a_choisir: int
    #: Écrans du plan aux dimensions illisibles, donc comptés nulle part.
    illisibles: int
