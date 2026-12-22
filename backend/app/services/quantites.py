"""Comptage en quantité, seule source des règles.

Un équipement est une unité (une lyre, un flight) ou se compte en quantité (40 câbles
dans un flight, des rouleaux de barnier) : il a alors une ligne `equipments_quantite`.
Compté, il n'a pas de modèle (un modèle regroupe des unités) et ne contient rien.

La quantité actuelle est la somme des mouvements, départ compris. Elle n'est jamais écrite
en valeur absolue : des mouvements s'additionnent dans n'importe quel ordre, ce qui rend
juste le rejeu des saisies hors ligne.
"""

from collections.abc import Collection

from fastapi import HTTPException, status
from sqlalchemy import func, select

from app.deps import DbSession
from app.models import AllocationPresta, Equipment, EquipmentQuantite, MouvementQuantite
from app.schemas.quantite import QuantiteCreate, QuantiteRead
from app.services.specs import detacher_modele

NOTE_DEPART = "Quantité de départ"


async def ids_comptes(db: DbSession, ids: Collection[int]) -> set[int]:
    """Parmi `ids`, ceux qui se comptent en quantité : ils ne s'allouent pas à l'unité et
    échappent à la règle de chevauchement des prestations."""
    if not ids:
        return set()
    return set(
        await db.scalars(
            select(EquipmentQuantite.equipment_id).where(EquipmentQuantite.equipment_id.in_(ids))
        )
    )


async def actuelles(db: DbSession, equipment_id: int | None = None) -> dict[int, int]:
    """Quantité actuelle de chaque équipement compté (ou d'un seul)."""
    stmt = (
        select(
            EquipmentQuantite.equipment_id, func.coalesce(func.sum(MouvementQuantite.delta), 0)
        )
        .outerjoin(
            MouvementQuantite, MouvementQuantite.equipment_id == EquipmentQuantite.equipment_id
        )
        .group_by(EquipmentQuantite.equipment_id)
    )
    if equipment_id is not None:
        stmt = stmt.where(EquipmentQuantite.equipment_id == equipment_id)
    return {eid: int(total) for eid, total in (await db.execute(stmt)).all()}


def lire(q: EquipmentQuantite, actuelle: int) -> QuantiteRead:
    return QuantiteRead(
        actuelle=actuelle,
        quantite_attendue=q.quantite_attendue,
        seuil_alerte=q.seuil_alerte,
        unite=q.unite,
        ecart=None if q.quantite_attendue is None else actuelle - q.quantite_attendue,
        stock_bas=q.seuil_alerte is not None and actuelle <= q.seuil_alerte,
    )


async def activer(db: DbSession, eq: Equipment, data: QuantiteCreate, membre_id: int) -> None:
    """Commence à compter `eq`. 400 sur un flight : lui contient, il ne se compte pas."""
    if eq.est_contenant:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un flight ne se compte pas en quantité : range le matériel dedans.",
        )
    if eq.modele_id is not None:
        await detacher_modele(db, eq)
    db.add(
        EquipmentQuantite(
            equipment_id=eq.id,
            quantite_attendue=data.quantite_attendue,
            seuil_alerte=data.seuil_alerte,
            unite=data.unite,
        )
    )
    await db.flush()
    if data.depart:
        db.add(
            MouvementQuantite(
                equipment_id=eq.id, membre_id=membre_id, delta=data.depart, note=NOTE_DEPART
            )
        )
        await db.flush()


async def desactiver(db: DbSession, q: EquipmentQuantite) -> None:
    """Cesse de compter : l'équipement redevient une unité, son historique s'efface.
    409 s'il est alloué en plusieurs exemplaires, ce qu'une unité ne permet pas."""
    en_nombre = await db.scalar(
        select(AllocationPresta.id)
        .where(AllocationPresta.equipment_id == q.equipment_id, AllocationPresta.quantite > 1)
        .limit(1)
    )
    if en_nombre is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ce matériel est alloué en plusieurs exemplaires à une prestation : "
            "il doit rester compté en quantité.",
        )
    await db.delete(q)
    await db.flush()
