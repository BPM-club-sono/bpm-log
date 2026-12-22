"""Comptage en quantité : ce qu'un équipement a en plus quand on le compte."""

from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, Field, StringConstraints

Unite = Annotated[
    Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None,
    BeforeValidator(lambda v: v or None),
]


class QuantiteReglages(BaseModel):
    """Réglages du comptage, tous facultatifs."""

    # Combien il devrait y en avoir (« 40 câbles dans ce flight »).
    quantite_attendue: int | None = Field(default=None, ge=0)
    # Prévenir quand il en reste ce nombre ou moins (« racheter du barnier »).
    seuil_alerte: int | None = Field(default=None, ge=0)
    unite: Unite = None


class QuantiteCreate(QuantiteReglages):
    """Active le comptage : combien il y en a maintenant."""

    depart: int = Field(default=0, ge=0)


class QuantiteRead(QuantiteReglages):
    """Quantité actuelle = somme des mouvements. Peut passer sous zéro si deux
    personnes retirent les mêmes unités hors ligne : c'est à voir, pas à cacher."""

    actuelle: int
    # Actuelle moins attendue ; None sans nombre attendu.
    ecart: int | None
    stock_bas: bool


class MouvementRead(BaseModel):
    """Une ligne d'historique : qui, combien, quand."""

    id: int
    membre_id: int | None
    membre_nom: str | None
    delta: int
    note: str | None
    presta_id: int | None
    date: datetime


class QuantiteDetail(QuantiteRead):
    historique: list[MouvementRead]
