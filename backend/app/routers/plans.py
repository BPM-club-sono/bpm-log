"""Plan Vectorworks (MVR) d'une prestation : dépôt, lecture face au Parc, ajout.

Préparation seulement, donc *online-only* comme les allocations : rien ici ne passe par
la file de synchronisation.
"""

import asyncio
from pathlib import Path, PurePosixPath

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.config import settings
from app.deps import CurrentUser, DbSession
from app.models import CorrespondancePlan, ObjetPlan, PlanMvr, Prestation
from app.schemas.plan import AjoutPlan, CorrespondanceIn, PlanRead
from app.security.rbac import RequireStaff
from app.services import plan_mvr
from app.services.erreurs import modele_or_404
from app.services.mvr import MvrInvalide, lire_mvr
from app.services.prestation_statut import recalculer_statut

router = APIRouter(prefix="/prestations/{presta_id}/plan", tags=["plans"])

#: Un peu sous le `client_max_body_size 20m` de nginx, qui compte aussi l'enveloppe.
MAX_OCTETS = 20_000_000


async def _presta_or_404(db: DbSession, presta_id: int, *, verrou: bool = False) -> Prestation:
    # NO KEY UPDATE : ne bloque pas la clé étrangère d'une allocation qu'on ajoute ailleurs.
    presta = await db.get(
        Prestation, presta_id, with_for_update={"key_share": True} if verrou else None
    )
    if presta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Prestation introuvable."
        )
    return presta


async def _plan(db: DbSession, presta_id: int) -> PlanMvr | None:
    return await db.scalar(select(PlanMvr).where(PlanMvr.presta_id == presta_id))


async def _plan_or_404(db: DbSession, presta_id: int) -> PlanMvr:
    plan = await _plan(db, presta_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Cette prestation n'a pas de plan."
        )
    return plan


@router.get("", response_model=PlanRead | None)
async def get_plan(presta_id: int, _user: CurrentUser, db: DbSession) -> PlanRead | None:
    """Le plan face au Parc, ou null si la prestation n'en a pas."""
    presta = await _presta_or_404(db, presta_id)
    plan = await _plan(db, presta_id)
    return await plan_mvr.lire(db, presta, plan) if plan else None


@router.put("", response_model=PlanRead)
async def deposer_plan(
    presta_id: int, user: RequireStaff, db: DbSession, fichier: UploadFile = File(...)
) -> PlanRead:
    """Dépose un plan ou remplace le précédent. Les allocations ne changent pas."""
    await _presta_or_404(db, presta_id)
    contenu = await fichier.read(MAX_OCTETS + 1)
    if len(contenu) > MAX_OCTETS:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Plan trop volumineux (max 20 Mo).",
        )
    try:
        lu = await asyncio.to_thread(lire_mvr, contenu)
    except MvrInvalide as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(err)
        ) from err

    # Deux dépôts simultanés se suivent, au lieu de se disputer la contrainte d'unicité.
    presta = await _presta_or_404(db, presta_id, verrou=True)
    plan = await _plan(db, presta_id)
    ancien_chemin = plan.chemin if plan else None
    chemin = plan_mvr.ecrire_fichier(lu.contenu)
    try:
        if plan is None:
            plan = PlanMvr(presta_id=presta_id)
            db.add(plan)
        else:
            avant = (
                await db.scalars(select(ObjetPlan).where(ObjetPlan.plan_id == plan.id))
            ).all()
            plan.ecarts = [
                e.model_dump(mode="json") for e in plan_mvr.comparer(avant, lu.objets)
            ]
            await db.execute(delete(ObjetPlan).where(ObjetPlan.plan_id == plan.id))
        # Certains navigateurs envoient un chemin complet.
        nom = PurePosixPath((fichier.filename or "").replace("\\", "/")).name
        plan.nom_fichier = nom.replace("\0", "")[:255] or "plan.mvr"
        plan.chemin = chemin
        plan.source = lu.source
        plan.importe_par_membre_id = user.id
        plan.importe_le = func.now()
        await db.flush()
        if lu.objets:
            await db.execute(
                insert(ObjetPlan),
                [
                    {
                        "plan_id": plan.id,
                        "uuid": o.uuid,
                        "genre": o.genre,
                        "nom": o.nom,
                        "quantite": o.quantite,
                        "x": o.x,
                        "y": o.y,
                        "z": o.z,
                    }
                    for o in lu.objets
                ],
            )
        # Lu avant le commit : ensuite, la prestation peut être supprimée à tout moment.
        await db.refresh(plan)
        reponse = await plan_mvr.lire(db, presta, plan)
        await db.commit()
    except BaseException:
        plan_mvr.effacer_fichier(chemin)
        raise
    if ancien_chemin:
        plan_mvr.effacer_fichier(ancien_chemin)
    return reponse


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def retirer_plan(presta_id: int, _user: RequireStaff, db: DbSession) -> None:
    """Retire le plan. Le matériel déjà ajouté reste dans la prestation."""
    # Attend un dépôt en cours, sinon son nouveau fichier resterait sur le disque.
    await _presta_or_404(db, presta_id, verrou=True)
    plan = await _plan_or_404(db, presta_id)
    chemin = plan.chemin
    await db.delete(plan)
    await db.commit()
    plan_mvr.effacer_fichier(chemin)


@router.get("/fichier", response_class=FileResponse)
async def telecharger_plan(presta_id: int, _user: CurrentUser, db: DbSession) -> FileResponse:
    plan = await _plan_or_404(db, presta_id)
    chemin = Path(settings.plans_dir) / plan.chemin
    if not chemin.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Le fichier du plan a disparu : dépose-le à nouveau.",
        )
    return FileResponse(chemin, media_type="application/zip", filename=plan.nom_fichier)


@router.put("/correspondances", response_model=PlanRead)
async def choisir_correspondance(
    presta_id: int, data: CorrespondanceIn, _user: RequireStaff, db: DbSession
) -> PlanRead:
    """Associe un type d'objet à un modèle, l'ignore, ou revient à la règle automatique.

    Le choix vaut pour tous les plans, présents et à venir.
    """
    presta = await _presta_or_404(db, presta_id)
    plan = await _plan_or_404(db, presta_id)
    if data.genre in plan_mvr.SANS_MODELE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Le son et le décor d'un plan sont indicatifs : ils ne s'associent pas.",
        )
    if data.modele_id is None and not data.ignorer:
        await db.execute(
            delete(CorrespondancePlan).where(
                CorrespondancePlan.genre == data.genre, CorrespondancePlan.nom == data.nom
            )
        )
    else:
        if data.modele_id is not None:
            await modele_or_404(db, data.modele_id)
        await db.execute(
            pg_insert(CorrespondancePlan)
            .values(genre=data.genre, nom=data.nom, modele_id=data.modele_id)
            .on_conflict_do_update(
                index_elements=["genre", "nom"], set_={"modele_id": data.modele_id}
            )
        )
    await db.commit()
    return await plan_mvr.lire(db, presta, plan)


@router.post("/ajout", response_model=AjoutPlan)
async def ajouter_a_la_prestation(
    presta_id: int, _user: RequireStaff, db: DbSession
) -> AjoutPlan:
    """Ajoute les unités BPM libres que le plan demande et que la prestation n'a pas.

    Rejouable : ce qui est déjà là compte, rien n'est ajouté en double.
    """
    presta = await _presta_or_404(db, presta_id)
    plan = await _plan_or_404(db, presta_id)
    ajoutes = await plan_mvr.ajouter(db, presta, plan)
    if ajoutes:
        await recalculer_statut(db, presta)
    await db.commit()
    return AjoutPlan(ajoutes=ajoutes, plan=await plan_mvr.lire(db, presta, plan))
