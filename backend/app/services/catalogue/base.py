"""Ce qu'un lecteur de site fournit. La lecture est pure : du texte en entrée, des données en
sortie, sans réseau ni base."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol


class FormeInattendue(Exception):
    """La page ne ressemble plus à ce que le lecteur sait lire."""


@dataclass(frozen=True)
class EntreePlan:
    url: str
    modifie_le: datetime | None


@dataclass(frozen=True)
class DeclinaisonLue:
    code: str
    libelle: str
    # Code formé par nous : une fois donné à une pièce, il ne change plus.
    forme: bool = False


@dataclass(frozen=True)
class FicheLue:
    """Un champ illisible ou ambigu reste None : jamais de valeur devinée."""

    ref_externe: str
    nom: str
    marque: str | None = None
    sous_titre: str | None = None
    description: str | None = None
    infos: str | None = None
    rubrique: str | None = None
    poids: float | None = None  # kg
    longueur: float | None = None  # cm
    largeur: float | None = None
    hauteur: float | None = None
    declinaisons: tuple[DeclinaisonLue, ...] = field(default=())


@dataclass(frozen=True)
class Temoin:
    """Fiche suivie par le contrôle quotidien, et les champs qu'on doit savoir y lire."""

    url: str
    champs: tuple[str, ...]


class Lecteur(Protocol):
    cle: str
    nom: str
    hotes: frozenset[str]
    index_url: str
    temoins: tuple[Temoin, ...]

    def plans_produits(self, xml: str) -> list[str]:
        """Depuis l'index des plans de site, ceux qui listent des produits."""
        ...

    def lire_plan(self, xml: str) -> list[EntreePlan]: ...

    def lire_fiche(self, html: str) -> FicheLue: ...
