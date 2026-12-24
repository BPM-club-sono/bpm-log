"""Plan Vectorworks (MVR) d'une prestation : dépôt, lecture face au Parc, ajout.

Préparation seulement, donc *online-only* comme les allocations : rien ici ne passe par
la file de synchronisation.
"""

import asyncio
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

from fastapi import APIRouter, File, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.config import settings
from app.deps import CurrentUser, DbSession
from app.models import (
    ArticleFournisseur,
    CorrespondancePlan,
    DeclinaisonArticle,
    Fournisseur,
    Membre,
    ObjetPlan,
    PlanMvr,
    Prestation,
    RepartitionPlan,
)
from app.schemas.plan import (
    AjoutPlan,
    CorrespondanceIn,
    DemandeRead,
    PlanRead,
    ReferenceIn,
    RepartitionIn,
)
from app.security.rbac import RequireStaff
from app.services import demande, plan_mvr, scene3d
from app.services.erreurs import introuvable, invalide, modele_or_404
from app.services.mvr import MvrInvalide, lire_mvr
from app.services.prestation_statut import recalculer_statut

router = APIRouter(prefix="/prestations/{presta_id}/plan", tags=["plans"])

#: Un peu sous le `client_max_body_size 20m` de nginx, qui compte aussi l'enveloppe.
MAX_OCTETS = 20_000_000
SANS_PLAN = "Cette prestation n'a pas de plan."
FICHIER_PERDU = "Le fichier du plan a disparu : dépose-le à nouveau."

#: Lire un plan peut prendre 200 Mo et quelques secondes : un seul à la fois, dépôts et
#: scènes confondus, même si le navigateur n'attend plus la réponse.
_lecteur = ThreadPoolExecutor(max_workers=1, thread_name_prefix="plan")


async def _lire_seul[T](lire: Callable[[], T]) -> T:
    return await asyncio.get_running_loop().run_in_executor(_lecteur, lire)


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
        raise introuvable(SANS_PLAN)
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
    # Rien d'écrit encore : rend la connexion à la base pendant la lecture.
    await db.commit()
    try:
        lu = await _lire_seul(lambda: lire_mvr(contenu))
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
        await plan_mvr.perimer_repartitions(db, presta_id, lu.objets)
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
        raise introuvable(FICHIER_PERDU)
    return FileResponse(chemin, media_type="application/zip", filename=plan.nom_fichier)


#: La dernière scène construite et le fichier dont elle vient. Un dépôt crée toujours un
#: nouveau fichier : celle-ci ne se périme pas. Seul `_lecteur` y touche.
_derniere_scene: tuple[str, bytes] = ("", b"")


def _construire_scene(chemin: str, objets: list) -> bytes:
    global _derniere_scene
    fichier = Path(settings.plans_dir) / chemin
    fichier.stat()  # disparu : on le dit, même si sa scène est encore là
    if _derniere_scene[0] != chemin:
        _derniere_scene = ("", b"")  # pas deux scènes en mémoire
        _derniere_scene = (chemin, scene3d.construire(fichier.read_bytes(), objets))
    return _derniere_scene[1]


async def _scene(db: DbSession, presta_id: int) -> bytes:
    # Une seule requête : un dépôt simultané ne peut pas mêler deux plans.
    lignes = (
        await db.execute(
            select(
                PlanMvr.chemin,
                ObjetPlan.uuid,
                ObjetPlan.genre,
                ObjetPlan.nom,
                ObjetPlan.quantite,
            )
            .outerjoin(ObjetPlan, ObjetPlan.plan_id == PlanMvr.id)
            .where(PlanMvr.presta_id == presta_id)
        )
    ).all()
    # Rend la connexion à la base pendant le calcul.
    await db.commit()
    if not lignes:
        raise introuvable(SANS_PLAN)
    objets = [ligne for ligne in lignes if ligne.uuid is not None]
    return await _lire_seul(lambda: _construire_scene(lignes[0].chemin, objets))


@router.get("/scene", response_class=Response)
async def lire_scene(presta_id: int, _user: CurrentUser, db: DbSession) -> Response:
    """La structure du plan en 3D : un glTF binaire, un nœud par objet du plan."""
    try:
        try:
            glb = await _scene(db, presta_id)
        except FileNotFoundError:
            # Un dépôt vient peut-être de remplacer le fichier : on relit le plan une fois.
            glb = await _scene(db, presta_id)
    except FileNotFoundError as err:
        raise introuvable(FICHIER_PERDU) from err
    except MvrInvalide as err:
        raise invalide(str(err)) from err
    return Response(glb, media_type="model/gltf-binary")


async def _verifier_reference(db: DbSession, ref: ReferenceIn) -> None:
    if await db.get(Fournisseur, ref.fournisseur_id) is None:
        raise introuvable("Fournisseur introuvable.")
    if ref.article_id is None:
        if ref.declinaison_id is not None:
            raise introuvable("Déclinaison introuvable pour cet article.")
        return
    article = await db.get(ArticleFournisseur, ref.article_id)
    if article is None or article.fournisseur_id != ref.fournisseur_id:
        raise introuvable("Article introuvable chez ce fournisseur.")
    if ref.declinaison_id is not None:
        declinaison = await db.get(DeclinaisonArticle, ref.declinaison_id)
        if declinaison is None or declinaison.article_id != article.id:
            raise introuvable("Déclinaison introuvable pour cet article.")


@router.put("/correspondances", response_model=PlanRead)
async def choisir_correspondance(
    presta_id: int, data: CorrespondanceIn, _user: RequireStaff, db: DbSession
) -> PlanRead:
    """Retient, pour un type d'objet, son modèle au Parc, sa référence chez un loueur, ou de
    l'ignorer. Le choix vaut pour tous les plans, présents et à venir.
    """
    presta = await _presta_or_404(db, presta_id)
    plan = await _plan_or_404(db, presta_id)
    if data.genre in plan_mvr.SANS_MODELE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Le son et le décor d'un plan sont indicatifs : ils ne s'associent pas.",
        )
    envoyes = data.model_fields_set & {"modele_id", "ignorer", "reference"}
    du_type = (CorrespondancePlan.genre == data.genre, CorrespondancePlan.nom == data.nom)
    if not envoyes:
        await db.execute(delete(CorrespondancePlan).where(*du_type))
    else:
        if data.modele_id is not None:
            await modele_or_404(db, data.modele_id)
        if data.reference is not None:
            await _verifier_reference(db, data.reference)
        # Créée et verrouillée d'un seul coup : une autre requête ne peut pas l'effacer
        # entre les deux, et deux choix sur un type ne s'écrasent pas.
        ident = await db.scalar(
            pg_insert(CorrespondancePlan)
            .values(genre=data.genre, nom=data.nom)
            .on_conflict_do_update(index_elements=["genre", "nom"], set_={"nom": data.nom})
            .returning(CorrespondancePlan.id)
        )
        choix = await db.get(CorrespondancePlan, ident, populate_existing=True)
        if "modele_id" in envoyes:
            avant = await plan_mvr.ligne(db, presta, plan, data.genre, data.nom)
            choix.modele_id = data.modele_id
            choix.ignore = False
        if "ignorer" in envoyes:
            choix.ignore = data.ignorer
        if "reference" in envoyes:
            ref = data.reference
            choix.fournisseur_id = ref.fournisseur_id if ref else None
            choix.article_id = ref.article_id if ref else None
            choix.declinaison_id = ref.declinaison_id if ref else None
        if "modele_id" in envoyes and avant is not None and not avant.ignore:
            await db.flush()
            apres = await plan_mvr.ligne(db, presta, plan, data.genre, data.nom)
            if apres.modele_id != avant.modele_id:
                # Les quantités choisies à la main valaient pour l'ancien modèle.
                await db.execute(
                    delete(RepartitionPlan).where(
                        RepartitionPlan.genre == data.genre, RepartitionPlan.nom == data.nom
                    )
                )
        if not choix.ignore and choix.modele_id is None and choix.fournisseur_id is None:
            await db.delete(choix)
    await db.commit()
    return await plan_mvr.lire(db, presta, plan)


@router.put("/repartition", response_model=PlanRead)
async def repartir_type(
    presta_id: int, data: RepartitionIn, _user: RequireStaff, db: DbSession
) -> PlanRead:
    """Fixe ce que BPM fournit à un type du plan, pour cette prestation seulement."""
    # Attend un dépôt en cours : la quantité prévue retenue doit être la sienne.
    presta = await _presta_or_404(db, presta_id, verrou=True)
    plan = await _plan_or_404(db, presta_id)
    ligne = await plan_mvr.ligne(db, presta, plan, data.genre, data.nom)
    if ligne is None:
        raise introuvable("Ce type n'est pas sur le plan.")
    du_type = (
        RepartitionPlan.presta_id == presta_id,
        RepartitionPlan.genre == data.genre,
        RepartitionPlan.nom == data.nom,
    )
    if data.bpm is None:
        await db.execute(delete(RepartitionPlan).where(*du_type))
    else:
        if ligne.ignore or ligne.genre in plan_mvr.SANS_MODELE:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Ce type n'est pas à répartir.",
            )
        if data.bpm > ligne.bpm_max:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"BPM ne peut en fournir que {ligne.bpm_max}.",
            )
        valeurs = {"prevu": ligne.prevu, "bpm": data.bpm}
        await db.execute(
            pg_insert(RepartitionPlan)
            .values(presta_id=presta_id, genre=data.genre, nom=data.nom, **valeurs)
            .on_conflict_do_update(index_elements=["presta_id", "genre", "nom"], set_=valeurs)
        )
    reponse = await plan_mvr.lire(db, presta, plan)
    await db.commit()
    return reponse


@router.get("/demande/{fournisseur_id}", response_model=DemandeRead)
async def lire_demande(
    presta_id: int, fournisseur_id: int, _user: RequireStaff, db: DbSession
) -> DemandeRead:
    """La demande de devis à un loueur, selon les choix du moment. Rien n'est enregistré."""
    presta = await _presta_or_404(db, presta_id)
    plan = await _plan_or_404(db, presta_id)
    fournisseur = await db.get(Fournisseur, fournisseur_id)
    if fournisseur is None:
        raise introuvable("Fournisseur introuvable.")
    lignes = (await plan_mvr.lire(db, presta, plan)).lignes
    rubriques, libres, retirees = demande.contenu(lignes, fournisseur_id)
    membre = (
        await db.get(Membre, presta.responsable_membre_id)
        if presta.responsable_membre_id
        else None
    )
    # Le texte part hors de BPM : ni adresse ni repli sur elle, le nom seul.
    nom = " ".join(v for v in (membre.prenom, membre.nom) if v) if membre else ""
    return DemandeRead(
        prestation=presta.nom,
        date_debut=presta.date_debut,
        date_fin=presta.date_fin,
        responsable=nom if nom and "@" not in nom else None,
        fournisseur=fournisseur.nom,
        contact=fournisseur.contact,
        rubriques=rubriques,
        libres=libres,
        retirees=retirees,
        a_choisir=sum(x.a_louer for x in lignes if x.a_choisir),
        illisibles=sum(x.illisibles for x in lignes if not x.ignore),
    )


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
