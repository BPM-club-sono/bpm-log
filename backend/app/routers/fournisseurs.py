"""Routes fournisseurs (matériel en location externe). Lecture pour tous, écriture Admin+Staff."""

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import EquipmentLocation, Fournisseur
from app.models.enums import RoleMembre
from app.schemas.equipment import FournisseurCreate, FournisseurRead, FournisseurUpdate
from app.security.rbac import RequireStaff
from app.services import barcode
from app.services.catalogue import LECTEURS

router = APIRouter(tags=["fournisseurs"])


async def _verifier_code(
    db: DbSession, code: str | None, fournisseur_id: int | None
) -> None:
    """Refuse un trigramme réservé ou déjà pris.

    Le format est déjà validé par le schéma ; restent les collisions et les
    préfixes que le parc s'est réservés (BPM en interne, EXT pour le matériel
    loué sans trigramme, TST pour les fixtures de test).
    """
    if code is None:
        return
    if code in barcode.PREFIXES_RESERVES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Le trigramme {code} est réservé.",
        )
    existing = await db.scalar(select(Fournisseur).where(Fournisseur.code == code))
    if existing is not None and existing.id != fournisseur_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Le trigramme {code} est déjà utilisé par « {existing.nom} ».",
        )


@router.get("/fournisseurs", response_model=list[FournisseurRead])
async def list_fournisseurs(_user: CurrentUser, db: DbSession) -> list[Fournisseur]:
    result = await db.scalars(
        select(Fournisseur).order_by(Fournisseur.favori.desc(), Fournisseur.nom)
    )
    return list(result.all())


@router.post(
    "/fournisseurs",
    response_model=FournisseurRead,
    status_code=201,
)
async def create_fournisseur(
    payload: FournisseurCreate,
    _user: RequireStaff,
    db: DbSession,
) -> Fournisseur:
    await _verifier_code(db, payload.code, None)
    fournisseur = Fournisseur(
        nom=payload.nom.strip(),
        code=payload.code,
        contact=payload.contact,
        favori=payload.favori,
    )
    db.add(fournisseur)
    await db.commit()
    await db.refresh(fournisseur)
    return fournisseur


@router.patch("/fournisseurs/{fournisseur_id}", response_model=FournisseurRead)
async def update_fournisseur(
    fournisseur_id: int,
    payload: FournisseurUpdate,
    user: RequireStaff,
    db: DbSession,
) -> Fournisseur:
    fournisseur = await db.get(Fournisseur, fournisseur_id)
    if fournisseur is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Fournisseur introuvable."
        )
    if payload.nom is not None:
        fournisseur.nom = payload.nom.strip()
    if payload.code is not None:
        await _verifier_code(db, payload.code, fournisseur.id)
        fournisseur.code = payload.code
    if payload.contact is not None:
        fournisseur.contact = payload.contact
    if payload.favori is not None:
        fournisseur.favori = payload.favori
    if "catalogue" in payload.model_fields_set and payload.catalogue != fournisseur.catalogue:
        if user.role != RoleMembre.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Seul un Admin choisit le catalogue en ligne.",
            )
        if payload.catalogue is not None and payload.catalogue not in LECTEURS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Catalogue inconnu."
            )
        fournisseur.catalogue = payload.catalogue
    await db.commit()
    await db.refresh(fournisseur)
    return fournisseur


@router.delete("/fournisseurs/{fournisseur_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_fournisseur(
    fournisseur_id: int,
    _user: RequireStaff,
    db: DbSession,
) -> None:
    fournisseur = await db.get(Fournisseur, fournisseur_id)
    if fournisseur is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Fournisseur introuvable."
        )
    used = await db.scalar(
        select(EquipmentLocation).where(
            EquipmentLocation.fournisseur_id == fournisseur_id
        )
    )
    if used is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ce fournisseur est rattaché à du matériel et ne peut pas être supprimé.",
        )
    await db.delete(fournisseur)
    await db.commit()
