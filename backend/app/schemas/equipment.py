"""Schémas Pydantic pour le catalogue : équipements, catégories, emplacements, fournisseurs."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field

from app.models.enums import AvancementTicket, StatutEquipment, TypeActionScan
from app.schemas.quantite import QuantiteCreate, QuantiteDetail, QuantiteRead
from app.services import barcode


def build_photo_url(chemin: str | None) -> str | None:
    """Construit l'URL publique d'une photo d'équipement à partir de son chemin."""
    return f"/api/photos/{chemin}" if chemin else None


class CategorieRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nom: str
    description: str | None
    parent_id: int | None = None
    # « Son › Ampli » : la catégorie précédée de ses ancêtres.
    chemin: str | None = None


#: Nom de modèle : espaces de bord retirés, jamais vide. Pas d'autre normalisation
#: (casse, tirets) : le nom saisi est le nom affiché, on veut des noms propres.
NomModele = Annotated[
    str,
    BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v),
    Field(min_length=1, max_length=120),
]


def _nom_court_vide(v):
    if isinstance(v, str):
        return v.strip() or None
    return v


def _nom_court_longueur(v: str | None) -> str | None:
    if v is not None and len(v) > 24:
        raise ValueError("Le nom court tient en 24 caractères maximum.")
    return v


#: Libellé court facultatif (listes sur téléphone) : espaces de bord retirés,
#: vide = absent. 24 caractères max, comme la colonne.
NomCourt = Annotated[
    str | None,
    BeforeValidator(_nom_court_vide),
    AfterValidator(_nom_court_longueur),
]


class ModeleRead(BaseModel):
    id: int
    nom: str
    nom_court: str | None = None
    marque: str | None
    categorie_id: int | None
    categorie_nom: str | None = None
    categorie_chemin: str | None = None
    description: str | None = None
    nb_unites: int = 0


class ModeleCreate(BaseModel):
    nom: NomModele
    nom_court: NomCourt = None
    marque: str | None = None
    categorie_id: int | None = None
    description: str | None = Field(default=None, max_length=20_000)


class ModeleUpdate(BaseModel):
    """Champs absents = inchangés ; `marque`/`categorie_id`/`description` à null = effacés."""

    nom: NomModele | None = None
    nom_court: NomCourt = None
    marque: str | None = None
    categorie_id: int | None = None
    description: str | None = Field(default=None, max_length=20_000)


class EmplacementRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nom: str
    zone_stockage: str | None
    parent_id: int | None = None


class EmplacementCreate(BaseModel):
    nom: str
    zone_stockage: str | None = None
    parent_id: int | None = None


class EmplacementUpdate(BaseModel):
    nom: str | None = None
    zone_stockage: str | None = None
    parent_id: int | None = None


#: Référence saisie à la main : normalisée puis validée sur le format imprimable
#: (QR version 1 + correction H, cf. app/services/barcode.py).
BarcodeCustom = Annotated[
    str,
    BeforeValidator(lambda v: barcode.normaliser(v) if isinstance(v, str) else v),
    Field(
        pattern=barcode.FORMAT_REFERENCE,
        description="Référence au format PPP-NNNNNN (3 lettres, 6 chiffres).",
    ),
]

#: Trigramme fournisseur, même traitement.
TrigrammeFournisseur = Annotated[
    str,
    BeforeValidator(lambda v: v.strip().upper() if isinstance(v, str) else v),
    Field(pattern=barcode.FORMAT_TRIGRAMME, description="Trigramme (3 lettres)."),
]


class FournisseurRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nom: str
    code: str | None = None
    contact: str | None
    favori: bool = False
    catalogue: str | None = None


class FournisseurCreate(BaseModel):
    nom: str
    code: TrigrammeFournisseur | None = None
    contact: str | None = None
    favori: bool = False


class FournisseurUpdate(BaseModel):
    nom: str | None = None
    code: TrigrammeFournisseur | None = None
    contact: str | None = None
    favori: bool | None = None
    # Admin seulement ; null = plus de catalogue.
    catalogue: str | None = None


class EquipmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    barcode_uid: str
    nom: str
    nom_court: str | None = None
    categorie_id: int | None
    emplacement_id: int | None
    statut_actuel: StatutEquipment
    created_at: datetime


class OccupationPresta(BaseModel):
    presta_id: int
    presta_nom: str


class EquipmentListItem(BaseModel):
    """Élément de la liste Parc : infos + nom catégorie/emplacement + preview par type."""

    id: int
    barcode_uid: str
    nom: str
    nom_court: str | None = None
    categorie_id: int | None
    categorie_nom: str | None
    modele_id: int | None = None
    modele_nom: str | None = None
    modele_nom_court: str | None = None
    emplacement_id: int | None
    emplacement_nom: str | None
    contenant_id: int | None = None
    contenant_nom: str | None = None
    est_contenant: bool = False
    statut_actuel: StatutEquipment
    photo_url: str | None
    externe: bool
    # None = matériel BPM.
    fournisseur_id: int | None = None
    fournisseur_nom: str | None = None
    fournisseur_code: str | None = None
    archive: bool = False
    # None = une unité ; sinon l'équipement se compte.
    quantite: QuantiteRead | None = None
    # Renseigné seulement avec `?pour_presta=` : prestation aux dates qui se
    # chevauchent qui tient déjà cette unité (elle n'est alors pas allouable).
    occupe_par: OccupationPresta | None = None


# --------------------------------------------------------------------------- #
# Fiche détaillée
# --------------------------------------------------------------------------- #
class LocationInfo(BaseModel):
    fournisseur_id: int | None
    fournisseur_nom: str | None
    reference_devis: str | None


class TicketHistoryItem(BaseModel):
    id: int
    description_panne: str | None
    avancement: AvancementTicket
    cout_estime: float | None
    date_declaration: datetime
    date_resolution: datetime | None


class ScanHistoryItem(BaseModel):
    id: int
    type_action: TypeActionScan
    contexte: str | None
    membre_nom: str | None
    emplacement_destination_id: int | None
    date_scan: datetime


class PathSegment(BaseModel):
    """Segment du fil d'Ariane de localisation (emplacement fixe ou contenant)."""

    kind: Literal["emplacement", "contenant"]
    id: int
    nom: str


class EquipmentDetail(BaseModel):
    id: int
    barcode_uid: str
    nom: str
    nom_court: str | None = None
    categorie_id: int | None
    categorie_nom: str | None
    modele_id: int | None = None
    modele_nom: str | None = None
    emplacement_id: int | None
    emplacement_nom: str | None
    contenant_id: int | None = None
    contenant_nom: str | None = None
    est_contenant: bool = False
    chemin: list[PathSegment] = []
    contenu: list[EquipmentListItem] = []
    statut_actuel: StatutEquipment
    photo_url: str | None
    externe: bool
    archive: bool = False
    remarque: str | None = None
    created_at: datetime
    quantite: QuantiteDetail | None = None
    location: LocationInfo | None = None
    tickets: list[TicketHistoryItem]
    scans: list[ScanHistoryItem]


# --------------------------------------------------------------------------- #
# Création / édition
# --------------------------------------------------------------------------- #
class EquipmentCreate(BaseModel):
    nom: str
    nom_court: NomCourt = None
    categorie_id: int | None = None
    # Obligatoire pour une unité (ni comptée, ni flight, ni location).
    modele_id: int | None = None
    emplacement_id: int | None = None
    contenant_id: int | None = None
    # Flight : équipement contenant (rangement). Exclut le comptage.
    est_contenant: bool = False
    statut_actuel: StatutEquipment = StatutEquipment.FONCTIONNEL
    # Note libre propre à l'unité (lampe faible, rayure…).
    remarque: str | None = None
    # Laisser vide pour une référence attribuée automatiquement.
    barcode_uid: BarcodeCustom | None = None
    # Présent : l'équipement se compte en quantité.
    quantite: QuantiteCreate | None = None
    # Location externe (option, pas un type)
    externe: bool = False
    fournisseur_id: int | None = None
    fournisseur_nom: str | None = None
    reference_devis: str | None = None
    # Création en série : N fiches numérotées « <nom> 1..N » (unités seulement).
    nombre: int = Field(default=1, ge=1)


class SerieCreee(BaseModel):
    """Résultat d'une création en série : les fiches créées, dans l'ordre."""

    ids: list[int]
    noms: list[str]
    modele_id: int | None


class EquipmentUpdate(BaseModel):
    nom: str | None = None
    # Fourni (même null/vide) : remplace ; absent = inchangé.
    nom_court: NomCourt = None
    categorie_id: int | None = None
    modele_id: int | None = None
    emplacement_id: int | None = None
    contenant_id: int | None = None
    est_contenant: bool | None = None
    statut_actuel: StatutEquipment | None = None
    barcode_uid: BarcodeCustom | None = None
    # Fournie (même vide) : remplace la remarque ; blanc = l'effacer.
    remarque: str | None = None
    # Fournie : règle le comptage, ou l'active (`depart` ne sert qu'à ce moment-là : ensuite,
    # la quantité ne bouge que par mouvements). null = cesser de compter. Absent = inchangé.
    quantite: QuantiteCreate | None = None
    # Location externe
    externe: bool | None = None
    fournisseur_id: int | None = None
    fournisseur_nom: str | None = None
    reference_devis: str | None = None


class PhotoUploadResult(BaseModel):
    photo_url: str | None

