"""Énumérations métier — reflètent les ENUM PostgreSQL du MCD."""

import enum


class RoleMembre(enum.StrEnum):
    ADMIN = "Admin"
    STAFF = "Staff"
    TECH = "Tech"


class StatutEquipment(enum.StrEnum):
    FONCTIONNEL = "Fonctionnel"
    EN_PANNE = "En_Panne"
    EN_REPARATION = "En_Reparation"
    PERDU = "Perdu"
    REFORME = "Reforme"


class TypeActionScan(enum.StrEnum):
    SCAN_ENTREE = "Scan_Entree"
    SCAN_SORTIE = "Scan_Sortie"
    CHANGEMENT_STATUT = "Changement_Statut"
    COMPTAGE = "Comptage"


class AvancementTicket(enum.StrEnum):
    A_FAIRE = "A_faire"
    EN_COURS = "En_cours"
    EN_ATTENTE_DE_PIECE = "En_attente_de_piece"
    RESOLU = "Resolu"


class TypeEvenementTicket(enum.StrEnum):
    """Type d'entrée dans le fil d'activité d'un ticket (façon GitHub issue)."""

    COMMENTAIRE = "Commentaire"
    CHANGEMENT_STATUT = "Changement_Statut"
    CHANGEMENT_COUT = "Changement_Cout"
    AJOUT_PHOTO = "Ajout_Photo"
    CHANGEMENT_ASSIGNATION = "Changement_Assignation"


class TypePrestation(enum.StrEnum):
    INTERNE = "Interne"
    EXTERNE = "Externe"


class StatutPrestation(enum.StrEnum):
    EBAUCHE = "Ebauche"  # phase de construction/ajustement juste après création
    EN_PREPARATION = "En_preparation"
    EN_COURS = "En_cours"
    TERMINEE = "Terminee"


class StatutAllocation(enum.StrEnum):
    PLANIFIE = "Planifie"
    SORTI = "Sorti"
    RETOURNE = "Retourne"


class DecisionCloture(enum.StrEnum):
    """Sort d'une allocation tranché à la clôture d'une prestation."""

    RETOURNE = "retourne"
    PERDU = "perdu"
    CASSE = "casse"
    OUVERT = "ouvert"  # laissé en suspens : l'écart reste à régler


class TypeChampSpec(enum.StrEnum):
    """Type de valeur d'un champ de spécification défini par l'admin."""

    NOMBRE = "nombre"
    TEXTE = "texte"
    CHOIX = "choix"
    OUI_NON = "oui_non"


class SensConnectique(enum.StrEnum):
    ENTREE = "entree"
    SORTIE = "sortie"


class GenreObjetPlan(enum.StrEnum):
    """Ce qu'est un objet d'un plan Vectorworks (services/mvr.py)."""

    PONT = "pont"
    PROJECTEUR = "projecteur"
    ECRAN = "ecran"
    PRATICABLE = "praticable"
    SON = "son"  # indicatif : le vrai modèle se choisit plus tard
    DECOR = "decor"  # murs, radiateurs… : pas du matériel
    AUTRE = "autre"
