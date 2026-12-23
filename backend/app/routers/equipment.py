"""Routes catalogue : Parc (unités et matériel compté en quantité),
fiche détaillée, création/édition (Admin+Staff), photo, fournisseurs."""

import uuid as uuid_lib
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select

from app.config import settings
from app.deps import CurrentUser, DbSession
from app.models import (
    AllocationPresta,
    Categorie,
    Emplacement,
    Equipment,
    EquipmentLocation,
    EquipmentQuantite,
    Fournisseur,
    LogScan,
    Membre,
    Modele,
    MouvementQuantite,
    Prestation,
    TicketReparation,
)
from app.models.enums import StatutEquipment, TypeActionScan
from app.schemas.equipment import (
    CategorieRead,
    EmplacementCreate,
    EmplacementRead,
    EmplacementUpdate,
    EquipmentCreate,
    EquipmentDetail,
    EquipmentListItem,
    EquipmentRead,
    EquipmentUpdate,
    LocationInfo,
    OccupationPresta,
    PathSegment,
    PhotoUploadResult,
    ScanHistoryItem,
    SerieCreee,
    TicketHistoryItem,
    build_photo_url,
)
from app.schemas.quantite import MouvementRead, QuantiteDetail
from app.security.rbac import RequireAdmin, RequireStaff
from app.services import (
    barcode,
    contenants,
    disponibilite,
    quantites,
    references,
    serie,
)
from app.services.categories import chemins, ids_descendants
from app.services.recherche import filtre_recherche
from app.services.specs import effacer_specs_propres

router = APIRouter(tags=["catalogue"])

_ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
_MAX_BYTES = 8 * 1024 * 1024  # 8 Mo

# Mouvements renvoyés avec la fiche ; la quantité, elle, les compte tous.
_HISTORIQUE_MAX = 50

_COMPTE_SANS_MODELE = "Un matériel compté en quantité n'a pas de modèle."
_COMPTE_PAS_FLIGHT = "Un matériel compté en quantité ne peut pas être un flight."


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _membre_nom(membre: Membre | None) -> str | None:
    if membre is None:
        return None
    parts = [p for p in (membre.prenom, membre.nom) if p]
    return " ".join(parts) or membre.email


async def _resolve_fournisseur(
    db: DbSession, fournisseur_id: int | None, fournisseur_nom: str | None
) -> int | None:
    """Renvoie l'id du fournisseur (existant ou créé à la volée)."""
    if fournisseur_id is not None:
        f = await db.get(Fournisseur, fournisseur_id)
        if f is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Fournisseur introuvable.",
            )
        return f.id
    if fournisseur_nom and fournisseur_nom.strip():
        nom = fournisseur_nom.strip()
        # Dédoublonne sur le nom : deux « Novelty » se disputeraient un trigramme
        # unique, et le matériel du même loueur porterait deux préfixes.
        existing = await db.scalar(
            select(Fournisseur).where(func.lower(Fournisseur.nom) == nom.lower())
        )
        if existing is not None:
            return existing.id
        f = Fournisseur(nom=nom)
        db.add(f)
        await db.flush()
        return f.id
    return None


async def _appliquer_modele(db: DbSession, eq: Equipment, modele_id: int) -> None:
    """Rattache `eq` à un modèle : la catégorie et les specs de l'item suivent
    celles du modèle (ses specs propres sont effacées).

    404 si le modèle n'existe pas, 400 sur un matériel compté (un modèle regroupe
    des unités).
    """
    modele = await db.get(Modele, modele_id)
    if modele is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Modèle introuvable.")
    if await db.get(EquipmentQuantite, eq.id) is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_COMPTE_SANS_MODELE)
    eq.modele_id = modele.id
    eq.categorie_id = modele.categorie_id
    await effacer_specs_propres(db, eq)


# --------------------------------------------------------------------------- #
# Contenants imbriqués (rangement hiérarchique)
# --------------------------------------------------------------------------- #
_DEPTH_GUARD = 32  # garde anti-boucle (données corrompues) sur les remontées d'arbre


async def _check_no_cycle(db: DbSession, item_id: int | None, new_parent_id: int | None) -> None:
    """Vérifie que ranger `item_id` dans `new_parent_id` ne crée pas de boucle.

    Lève 409 si le parent est l'item lui-même ou l'un de ses descendants, 404 s'il
    n'existe pas. À appeler avant tout assignation de `contenant_id`.
    """
    if new_parent_id is None:
        return
    if new_parent_id == item_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Un contenant ne peut pas se contenir lui-même.",
        )
    current_id: int | None = new_parent_id
    seen: set[int] = set()
    for _ in range(_DEPTH_GUARD):
        if current_id is None:
            return
        if current_id == item_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Déplacement impossible : cela créerait une boucle de contenants.",
            )
        if current_id in seen:
            return
        seen.add(current_id)
        parent = await db.get(Equipment, current_id)
        if parent is None:
            if current_id == new_parent_id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Contenant introuvable.",
                )
            return
        current_id = parent.contenant_id


async def _ensure_flight(db: DbSession, contenant_id: int) -> Equipment:
    """Vérifie que la cible d'un rangement est bien un flight (est_contenant).

    Lève 404 si l'équipement cible n'existe pas, 400 s'il n'est pas un flight.
    À appeler avant `_check_no_cycle` lors d'une assignation de `contenant_id`.
    """
    contenant = await db.get(Equipment, contenant_id)
    if contenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contenant introuvable."
        )
    if not contenant.est_contenant:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="L'équipement cible n'est pas un flight (contenant).",
        )
    return contenant


async def _apply_est_contenant(db: DbSession, eq: Equipment, value: bool) -> None:
    """Change le marquage flight d'un équipement en protégeant les invariants.

    400 si on marque un matériel compté, 409 si on démarque un flight non vide.
    """
    if value == eq.est_contenant:
        return
    if value:
        if await db.get(EquipmentQuantite, eq.id) is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=_COMPTE_PAS_FLIGHT
            )
        eq.est_contenant = True
    else:
        child_id = await db.scalar(
            select(Equipment.id).where(Equipment.contenant_id == eq.id).limit(1)
        )
        if child_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ce flight contient encore du matériel. Videz-le d'abord.",
            )
        eq.est_contenant = False


async def _compute_chemin(db: DbSession, eq: Equipment) -> list[PathSegment]:
    """Fil d'Ariane de localisation, du plus large au plus précis (exclut `eq`).

    Remonte les contenants jusqu'à la racine, puis les emplacements parents de
    celle-ci : ex. Dépôt > Étagère A > Flight MH (pour une lyre dans le Flight MH).
    """
    containers: list[Equipment] = []
    current = eq
    seen_eq: set[int] = {eq.id}
    for _ in range(_DEPTH_GUARD):
        if current.contenant_id is None or current.contenant_id in seen_eq:
            break
        parent = await db.get(Equipment, current.contenant_id)
        if parent is None:
            break
        seen_eq.add(parent.id)
        containers.append(parent)
        current = parent

    emplacements: list[Emplacement] = []
    emp_id = current.emplacement_id
    seen_emp: set[int] = set()
    for _ in range(_DEPTH_GUARD):
        if emp_id is None or emp_id in seen_emp:
            break
        emp = await db.get(Emplacement, emp_id)
        if emp is None:
            break
        seen_emp.add(emp.id)
        emplacements.append(emp)
        emp_id = emp.parent_id

    segments: list[PathSegment] = [
        PathSegment(kind="emplacement", id=emp.id, nom=emp.nom)
        for emp in reversed(emplacements)
    ]
    segments += [
        PathSegment(kind="contenant", id=cont.id, nom=cont.nom)
        for cont in reversed(containers)
    ]
    return segments


async def _en_liste(
    db: DbSession, equipments: list[Equipment], pour_presta: int | None = None
) -> list[EquipmentListItem]:
    """Les lignes de toutes les listes : parc, contenu d'un flight, rangement."""
    # Maps en masse (parc de petite taille).
    cat_map = {c.id: c.nom for c in (await db.scalars(select(Categorie))).all()}
    modele_map = {m.id: m for m in (await db.scalars(select(Modele))).all()}
    emp_map = {e.id: e.nom for e in (await db.scalars(select(Emplacement))).all()}
    # Nom de chaque équipement (pour contenant_nom).
    eq_rows = (await db.execute(select(Equipment.id, Equipment.nom))).all()
    eq_nom_map = {i: n for i, n in eq_rows}
    compte_map = {q.equipment_id: q for q in (await db.scalars(select(EquipmentQuantite))).all()}
    actuelles = await quantites.actuelles(db)
    loc_map = {
        eid: loueur
        for eid, *loueur in (
            await db.execute(
                select(
                    EquipmentLocation.equipment_id,
                    Fournisseur.id,
                    Fournisseur.nom,
                    Fournisseur.code,
                ).join(Fournisseur, Fournisseur.id == EquipmentLocation.fournisseur_id)
            )
        ).all()
    }
    occupation_map: dict[int, tuple[int, str]] = {}
    if pour_presta is not None:
        presta = await db.get(Prestation, pour_presta)
        if presta is not None:
            unitaires = [e.id for e in equipments if e.id not in compte_map]
            occupation_map = await disponibilite.occupations(db, presta, unitaires)

    items: list[EquipmentListItem] = []
    for eq in equipments:
        fournisseur = loc_map.get(eq.id)
        modele = modele_map.get(eq.modele_id)
        is_externe = fournisseur is not None

        items.append(
            EquipmentListItem(
                id=eq.id,
                barcode_uid=eq.barcode_uid,
                nom=eq.nom,
                nom_court=eq.nom_court,
                categorie_id=eq.categorie_id,
                categorie_nom=cat_map.get(eq.categorie_id) if eq.categorie_id else None,
                modele_id=eq.modele_id,
                modele_nom=modele.nom if modele else None,
                modele_nom_court=modele.nom_court if modele else None,
                emplacement_id=eq.emplacement_id,
                emplacement_nom=emp_map.get(eq.emplacement_id) if eq.emplacement_id else None,
                contenant_id=eq.contenant_id,
                contenant_nom=eq_nom_map.get(eq.contenant_id) if eq.contenant_id else None,
                est_contenant=eq.est_contenant,
                statut_actuel=eq.statut_actuel,
                photo_url=build_photo_url(eq.photo_chemin),
                externe=is_externe,
                fournisseur_id=fournisseur[0] if fournisseur else None,
                fournisseur_nom=fournisseur[1] if fournisseur else None,
                fournisseur_code=fournisseur[2] if fournisseur else None,
                archive=eq.archive,
                quantite=(
                    quantites.lire(compte, actuelles[eq.id])
                    if (compte := compte_map.get(eq.id))
                    else None
                ),
                occupe_par=(
                    OccupationPresta(presta_id=occ[0], presta_nom=occ[1])
                    if (occ := occupation_map.get(eq.id))
                    else None
                ),
            )
        )
    return items


async def _build_contenu(db: DbSession, container_id: int) -> list[EquipmentListItem]:
    """Enfants directs d'un contenant."""
    enfants = (
        await db.scalars(
            select(Equipment).where(Equipment.contenant_id == container_id).order_by(Equipment.nom)
        )
    ).all()
    return await _en_liste(db, list(enfants)) if enfants else []


async def _build_detail(db: DbSession, eq: Equipment, membre_id: int) -> EquipmentDetail:
    categorie = await db.get(Categorie, eq.categorie_id) if eq.categorie_id else None
    modele = await db.get(Modele, eq.modele_id) if eq.modele_id else None
    emplacement = await db.get(Emplacement, eq.emplacement_id) if eq.emplacement_id else None
    contenant = await db.get(Equipment, eq.contenant_id) if eq.contenant_id else None
    chemin = await _compute_chemin(db, eq)
    contenu = await _build_contenu(db, eq.id)
    location = await db.get(EquipmentLocation, eq.id)

    quantite_info: QuantiteDetail | None = None
    if (compte := await db.get(EquipmentQuantite, eq.id)) is not None:
        rows = (
            await db.execute(
                select(MouvementQuantite, Membre)
                .outerjoin(Membre, Membre.id == MouvementQuantite.membre_id)
                .where(MouvementQuantite.equipment_id == eq.id)
                .order_by(MouvementQuantite.date.desc(), MouvementQuantite.id.desc())
                .limit(_HISTORIQUE_MAX)
            )
        ).all()
        actuelle = (await quantites.actuelles(db, eq.id))[eq.id]
        quantite_info = QuantiteDetail(
            **quantites.lire(compte, actuelle).model_dump(),
            historique=[
                MouvementRead(
                    id=m.id,
                    membre_id=m.membre_id,
                    membre_nom=_membre_nom(membre),
                    delta=m.delta,
                    note=m.note,
                    presta_id=m.presta_id,
                    date=m.date,
                )
                for m, membre in rows
            ],
        )

    location_info: LocationInfo | None = None
    if location is not None:
        fournisseur = await db.get(Fournisseur, location.fournisseur_id)
        location_info = LocationInfo(
            fournisseur_id=location.fournisseur_id,
            fournisseur_nom=fournisseur.nom if fournisseur else None,
            reference_devis=location.reference_devis,
        )

    ticket_rows = (
        await db.scalars(
            select(TicketReparation)
            .where(TicketReparation.equipment_id == eq.id)
            .order_by(TicketReparation.date_declaration.desc())
        )
    ).all()
    tickets = [
        TicketHistoryItem(
            id=t.id,
            description_panne=t.description_panne,
            avancement=t.avancement,
            cout_estime=t.cout_estime,
            date_declaration=t.date_declaration,
            date_resolution=t.date_resolution,
        )
        for t in ticket_rows
    ]

    scan_rows = (
        await db.execute(
            select(LogScan, Membre)
            .join(Membre, Membre.id == LogScan.membre_id)
            .where(LogScan.equipment_id == eq.id)
            .order_by(LogScan.date_scan.desc())
            .limit(30)
        )
    ).all()
    scans = [
        ScanHistoryItem(
            id=log.id,
            type_action=log.type_action,
            contexte=log.contexte,
            membre_nom=_membre_nom(membre),
            emplacement_destination_id=log.emplacement_destination_id,
            date_scan=log.date_scan,
        )
        for log, membre in scan_rows
    ]

    return EquipmentDetail(
        id=eq.id,
        barcode_uid=eq.barcode_uid,
        nom=eq.nom,
        nom_court=eq.nom_court,
        categorie_id=eq.categorie_id,
        categorie_nom=categorie.nom if categorie else None,
        modele_id=eq.modele_id,
        modele_nom=modele.nom if modele else None,
        emplacement_id=eq.emplacement_id,
        emplacement_nom=emplacement.nom if emplacement else None,
        contenant_id=eq.contenant_id,
        contenant_nom=contenant.nom if contenant else None,
        est_contenant=eq.est_contenant,
        chemin=chemin,
        contenu=contenu,
        statut_actuel=eq.statut_actuel,
        photo_url=build_photo_url(eq.photo_chemin),
        externe=location is not None,
        archive=eq.archive,
        remarque=eq.remarque,
        created_at=eq.created_at,
        quantite=quantite_info,
        location=location_info,
        tickets=tickets,
        scans=scans,
    )


# --------------------------------------------------------------------------- #
# Liste (Parc unifié)
# --------------------------------------------------------------------------- #
@router.get("/equipments", response_model=list[EquipmentListItem])
async def list_equipments(
    user: CurrentUser,
    db: DbSession,
    q: str | None = Query(
        default=None, description="Recherche sur le nom, le code-barres ou le modèle"
    ),
    categorie_id: int | None = Query(default=None),
    modele_id: int | None = Query(default=None),
    emplacement_id: int | None = Query(default=None),
    statut: StatutEquipment | None = Query(default=None),
    externe: bool | None = Query(default=None),
    contenant_id: int | None = Query(
        default=None, description="Filtre : contenu direct de ce contenant"
    ),
    racine: bool = Query(
        default=False, description="true = seulement les items hors contenant (racine)"
    ),
    archive: bool = Query(
        default=False,
        description="false (défaut) = matériel actif ; true = matériel archivé",
    ),
    pour_presta: int | None = Query(
        default=None,
        description="Renseigne `occupe_par` : prestation qui tient déjà l'unité sur "
        "une période qui chevauche celle-ci",
    ),
) -> list[EquipmentListItem]:
    stmt = select(Equipment).outerjoin(Modele, Modele.id == Equipment.modele_id)
    cond = filtre_recherche(
        q, Equipment.nom, Equipment.nom_court, Equipment.barcode_uid, Modele.nom, Modele.nom_court
    )
    if cond is not None:
        stmt = stmt.where(cond)
    if categorie_id is not None:
        # Une catégorie couvre aussi ses sous-catégories, à toute profondeur.
        stmt = stmt.where(Equipment.categorie_id.in_(ids_descendants(categorie_id)))
    if modele_id is not None:
        stmt = stmt.where(Equipment.modele_id == modele_id)
    if emplacement_id is not None:
        stmt = stmt.where(Equipment.emplacement_id == emplacement_id)
    if statut is not None:
        stmt = stmt.where(Equipment.statut_actuel == statut)
    if contenant_id is not None:
        stmt = stmt.where(Equipment.contenant_id == contenant_id)
    if racine:
        stmt = stmt.where(Equipment.contenant_id.is_(None))
    stmt = stmt.where(Equipment.archive == archive)
    stmt = stmt.order_by(Equipment.nom)

    equipments = list((await db.scalars(stmt)).all())

    items = await _en_liste(db, equipments, pour_presta)
    return items if externe is None else [i for i in items if i.externe == externe]


@router.get("/equipments/by-barcode/{barcode_uid}", response_model=EquipmentRead)
async def get_equipment_by_barcode(
    barcode_uid: str,
    _user: CurrentUser,
    db: DbSession,
) -> Equipment:
    """Résout un code-barres scanné vers son équipement (utilisé par le scanner)."""
    code = barcode.normaliser(barcode_uid)
    equipment = await db.scalar(select(Equipment).where(Equipment.barcode_uid == code))
    if equipment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Aucun équipement avec le code-barres {code}.",
        )
    return equipment


@router.get("/equipments/noms-serie", response_model=list[str])
async def apercu_noms_serie(
    db: DbSession,
    _user: CurrentUser,
    base: str = Query(min_length=1),
    nombre: int = Query(ge=1),
) -> list[str]:
    """Aperçu des noms qu'une création en série de `nombre` unités produirait."""
    if not base.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Le nom est obligatoire.",
        )
    return await serie.noms_serie(db, base, nombre)


@router.get("/equipments/{equipment_id}", response_model=EquipmentDetail)
async def get_equipment(equipment_id: int, user: CurrentUser, db: DbSession) -> EquipmentDetail:
    """Fiche détaillée d'un équipement (infos, comptage, historiques)."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    return await _build_detail(db, eq, user.id)


@router.get("/equipments/{equipment_id}/contenu", response_model=list[EquipmentListItem])
async def get_equipment_contenu(
    equipment_id: int,
    _user: CurrentUser,
    db: DbSession,
    recursif: bool = Query(default=False, description="true = tout le sous-arbre"),
) -> list[EquipmentListItem]:
    """Contenu d'un contenant : enfants directs, ou tout le sous-arbre si `recursif`."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    if not recursif:
        return await _build_contenu(db, equipment_id)

    # Parcours en largeur, garde anti-boucle.
    out: list[EquipmentListItem] = []
    queue: list[int] = [equipment_id]
    seen: set[int] = {equipment_id}
    for _ in range(_DEPTH_GUARD):
        if not queue:
            break
        next_queue: list[int] = []
        for cid in queue:
            for child in await _build_contenu(db, cid):
                if child.id in seen:
                    continue
                seen.add(child.id)
                out.append(child)
                if child.est_contenant:
                    next_queue.append(child.id)
        queue = next_queue
    return out


# --------------------------------------------------------------------------- #
# Création / édition (Admin + Staff)
# --------------------------------------------------------------------------- #
async def _prefixe_equipment(
    db: DbSession, externe: bool, fournisseur_id: int | None
) -> str:
    """Trigramme à imprimer : celui du fournisseur pour du loué, BPM sinon."""
    if not externe or fournisseur_id is None:
        return barcode.PREFIXE_INTERNE
    f = await db.get(Fournisseur, fournisseur_id)
    return (f.code if f is not None and f.code else None) or barcode.PREFIXE_EXTERNE


async def _reserver_reference(db: DbSession, prefixe: str) -> tuple[int, str]:
    """Réserve un id et sa référence, en traduisant les échecs en réponses HTTP."""
    try:
        return await references.reserver(db, prefixe)
    except references.NumerotationEpuisee as exc:
        raise HTTPException(
            status_code=status.HTTP_507_INSUFFICIENT_STORAGE,
            detail=f"Plus de référence disponible : le numéro dépasse {barcode.NUMERO_MAX}.",
        ) from exc
    except references.ReferenceIndisponible as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Impossible d'attribuer une référence libre.",
        ) from exc


async def _assign_barcode(db: DbSession, eq: Equipment, provided: str | None) -> None:
    """Applique une référence fournie par le client (déjà validée par Pydantic)."""
    if not (provided and provided.strip()):
        return
    code = barcode.normaliser(provided)
    existing = await db.scalar(select(Equipment).where(Equipment.barcode_uid == code))
    if existing is not None and existing.id != eq.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Le code-barres {code} est déjà utilisé.",
        )
    eq.barcode_uid = code


async def lire_photo(file: UploadFile | None) -> tuple[bytes, str] | None:
    """Lit et valide une photo téléversée : (contenu, extension), ou None sans fichier.

    415 si le format n'est pas une image acceptée, 413 au-delà de 8 Mo.
    """
    if file is None:
        return None
    ext = _ALLOWED_TYPES.get(file.content_type or "")
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Format image non supporté (jpeg, png, webp).",
        )
    data = await file.read()
    if len(data) > _MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image trop volumineuse (max 8 Mo).",
        )
    return data, ext


def ecrire_photo(data: bytes, ext: str) -> str:
    """Écrit la photo sous un nom unique dans le dossier photos et renvoie ce nom."""
    photos_dir = Path(settings.photos_dir)
    photos_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid_lib.uuid4().hex}{ext}"
    (photos_dir / filename).write_bytes(data)
    return filename


def effacer_photos(noms: list[str]) -> None:
    """Supprime des fichiers photo du disque (nettoyage après un échec)."""
    for nom in noms:
        (Path(settings.photos_dir) / nom).unlink(missing_ok=True)


async def creer_equipements(
    db: DbSession,
    payload: EquipmentCreate,
    user: Membre,
    photo: tuple[bytes, str] | None,
) -> list[Equipment]:
    """Crée `payload.nombre` équipements (unités, matériel compté, flight, location).

    Une fiche seule garde le nom saisi ; une série (N > 1) est numérotée
    « <nom> k » à la suite des numéros déjà pris. Chaque fiche reçoit sa propre
    copie de la photo : supprimer la photo d'une fiche efface son fichier.
    **Ne commit pas** ; en cas d'échec, les fichiers photo déjà écrits sont effacés.
    """
    if not payload.nom.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Le nom est obligatoire.",
        )
    if payload.nombre > 1:
        # Une série = des unités interchangeables : ni matériel compté,
        # ni flight, ni code-barres imposé (il serait le même pour toutes).
        if payload.quantite is not None or payload.est_contenant:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Seule une unité se crée en série (ni flight, ni matériel compté).",
            )
        if payload.barcode_uid:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Une série ne peut pas porter un code-barres imposé.",
            )
    if payload.est_contenant and payload.quantite is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_COMPTE_PAS_FLIGHT)
    # Une unité porte son modèle dès la création (ajout en nombre aux
    # prestations). Un flight est souvent unique, une location n'est pas à nous.
    if (
        payload.modele_id is None
        and payload.quantite is None
        and not payload.est_contenant
        and not payload.externe
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Le modèle est obligatoire pour un équipement unitaire.",
        )
    if payload.modele_id is not None and payload.quantite is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_COMPTE_SANS_MODELE)
    # Règle de frontière : ranger dans un contenant exclut l'emplacement fixe.
    if payload.contenant_id is not None:
        await _ensure_flight(db, payload.contenant_id)
        await _check_no_cycle(db, None, payload.contenant_id)
    # Le fournisseur est résolu avant l'INSERT : son trigramme préfixe la
    # référence, qui doit être connue dès la création de la ligne.
    fournisseur_id: int | None = None
    if payload.externe:
        fournisseur_id = await _resolve_fournisseur(
            db, payload.fournisseur_id, payload.fournisseur_nom
        )
        if fournisseur_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Un fournisseur est requis pour un matériel en location externe.",
            )

    prefixe = await _prefixe_equipment(db, payload.externe, fournisseur_id)
    noms = (
        [payload.nom]
        if payload.nombre == 1
        else await serie.noms_serie(db, payload.nom, payload.nombre)
    )
    try:
        noms_courts = serie.noms_courts_serie(payload.nom, noms, payload.nom_court)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc

    photos_ecrites: list[str] = []
    eqs: list[Equipment] = []
    try:
        for nom, nom_court in zip(noms, noms_courts, strict=True):
            eq_id, reference = await _reserver_reference(db, prefixe)
            photo_chemin: str | None = None
            if photo is not None:
                photo_chemin = ecrire_photo(*photo)
                photos_ecrites.append(photo_chemin)
            eq = Equipment(
                id=eq_id,
                barcode_uid=reference,
                nom=nom,
                nom_court=nom_court,
                categorie_id=payload.categorie_id,
                emplacement_id=(
                    None if payload.contenant_id is not None else payload.emplacement_id
                ),
                contenant_id=payload.contenant_id,
                est_contenant=payload.est_contenant,
                statut_actuel=payload.statut_actuel,
                photo_chemin=photo_chemin,
                remarque=(payload.remarque or "").strip() or None,
                created_by_membre_id=user.id,
            )
            db.add(eq)
            await db.flush()
            if payload.barcode_uid:
                await _assign_barcode(db, eq, payload.barcode_uid)

            if payload.modele_id is not None:
                await _appliquer_modele(db, eq, payload.modele_id)

            if payload.quantite is not None:
                await quantites.activer(db, eq, payload.quantite, user.id)

            if fournisseur_id is not None:
                db.add(
                    EquipmentLocation(
                        equipment_id=eq.id,
                        fournisseur_id=fournisseur_id,
                        reference_devis=payload.reference_devis,
                    )
                )
            eqs.append(eq)
        await db.flush()
    except BaseException:
        effacer_photos(photos_ecrites)
        raise
    return eqs


@router.post(
    "/equipments",
    response_model=EquipmentDetail,
    status_code=status.HTTP_201_CREATED,
)
async def create_equipment(
    payload: EquipmentCreate,
    user: RequireStaff,
    db: DbSession,
) -> EquipmentDetail:
    """Crée un équipement (unité, matériel compté ou flight, option location externe)."""
    # Cette route renvoie une seule fiche : une série passe par /equipments/serie.
    if payload.nombre > 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Utilise /equipments/serie pour créer plusieurs exemplaires.",
        )
    eqs = await creer_equipements(db, payload, user, photo=None)
    await db.commit()
    await db.refresh(eqs[0])
    return await _build_detail(db, eqs[0], user.id)


def lire_donnees[T: BaseModel](raw: str, schema: type[T]) -> T:
    """Parse le champ JSON `donnees` d'un multipart ; 422 si invalide."""
    try:
        return schema.model_validate_json(raw)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors(include_url=False)) from exc


@router.post(
    "/equipments/serie",
    response_model=SerieCreee,
    status_code=status.HTTP_201_CREATED,
)
async def creer_serie(
    user: RequireStaff,
    db: DbSession,
    donnees: str = Form(..., description="JSON d'EquipmentCreate."),
    photo: UploadFile | None = File(None),
) -> SerieCreee:
    """Crée N fiches d'un coup (multipart : données JSON + photo optionnelle, copiée)."""
    payload = lire_donnees(donnees, EquipmentCreate)
    # Lue et validée avant toute écriture en base : une photo refusée ne crée rien.
    image = await lire_photo(photo)
    eqs = await creer_equipements(db, payload, user, image)
    try:
        await db.commit()
    except BaseException:
        effacer_photos([e.photo_chemin for e in eqs if e.photo_chemin])
        raise
    return SerieCreee(
        ids=[e.id for e in eqs], noms=[e.nom for e in eqs], modele_id=payload.modele_id
    )


@router.patch("/equipments/{equipment_id}", response_model=EquipmentDetail)
async def update_equipment(
    equipment_id: int,
    payload: EquipmentUpdate,
    user: RequireStaff,
    db: DbSession,
) -> EquipmentDetail:
    """Met à jour un équipement (champs, comptage, location)."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )

    if payload.nom is not None:
        eq.nom = payload.nom
    if "nom_court" in payload.model_fields_set:
        eq.nom_court = payload.nom_court
    # Dans cet ordre : cesser d'être un flight permet de compter, cesser de compter permet
    # de prendre un modèle. Un même enregistrement peut faire les deux.
    if payload.est_contenant is False:
        await _apply_est_contenant(db, eq, False)
    if "quantite" in payload.model_fields_set:
        compte = await db.get(EquipmentQuantite, eq.id)
        if payload.quantite is None:
            if compte is not None:
                await quantites.desactiver(db, compte)
        elif compte is None:
            await quantites.activer(db, eq, payload.quantite, user.id)
        else:
            # `depart` est ignoré : la quantité ne bouge plus que par mouvements.
            compte.quantite_attendue = payload.quantite.quantite_attendue
            compte.seuil_alerte = payload.quantite.seuil_alerte
            compte.unite = payload.quantite.unite

    if payload.modele_id is not None:
        await _appliquer_modele(db, eq, payload.modele_id)
    elif payload.categorie_id is not None and payload.categorie_id != eq.categorie_id:
        # Avec un modèle, la catégorie est celle du modèle (on la change là-bas).
        if eq.modele_id is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La catégorie suit le modèle : change-la sur le modèle.",
            )
        # Comme sur le modèle : les valeurs saisies restent en base, masquées.
        eq.categorie_id = payload.categorie_id
    # Localisation : emplacement fixe et contenant sont exclusifs (règle de frontière).
    # Poser l'un efface l'autre ; si les deux sont fournis, le contenant l'emporte.
    if payload.emplacement_id is not None:
        eq.emplacement_id = payload.emplacement_id
        eq.contenant_id = None
    if payload.contenant_id is not None:
        await _ensure_flight(db, payload.contenant_id)
        await _check_no_cycle(db, eq.id, payload.contenant_id)
        eq.contenant_id = payload.contenant_id
        eq.emplacement_id = None
    if payload.est_contenant is not None:
        await _apply_est_contenant(db, eq, payload.est_contenant)
    if payload.statut_actuel is not None:
        if payload.statut_actuel != eq.statut_actuel:
            # Trace le changement de statut dans l'historique d'activité.
            db.add(
                LogScan(
                    uuid_client=uuid_lib.uuid4(),
                    equipment_id=eq.id,
                    membre_id=user.id,
                    type_action=TypeActionScan.CHANGEMENT_STATUT,
                    contexte=f"→ {payload.statut_actuel.replace('_', ' ')}",
                )
            )
        eq.statut_actuel = payload.statut_actuel
    if payload.barcode_uid is not None:
        await _assign_barcode(db, eq, payload.barcode_uid)
    if "remarque" in payload.model_fields_set:
        eq.remarque = (payload.remarque or "").strip() or None

    if payload.externe is not None:
        location = await db.get(EquipmentLocation, eq.id)
        if payload.externe:
            fournisseur_id = await _resolve_fournisseur(
                db, payload.fournisseur_id, payload.fournisseur_nom
            )
            if location is None:
                if fournisseur_id is None:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Un fournisseur est requis pour un matériel en location externe.",
                    )
                db.add(
                    EquipmentLocation(
                        equipment_id=eq.id,
                        fournisseur_id=fournisseur_id,
                        reference_devis=payload.reference_devis,
                    )
                )
            else:
                if fournisseur_id is not None:
                    location.fournisseur_id = fournisseur_id
                if payload.reference_devis is not None:
                    location.reference_devis = payload.reference_devis
        elif location is not None:
            await db.delete(location)
    elif payload.reference_devis is not None:
        location = await db.get(EquipmentLocation, eq.id)
        if location is not None:
            location.reference_devis = payload.reference_devis

    await db.commit()
    await db.refresh(eq)
    return await _build_detail(db, eq, user.id)


@router.post("/equipments/{equipment_id}/photo", response_model=PhotoUploadResult)
async def upload_equipment_photo(
    equipment_id: int,
    user: RequireStaff,
    db: DbSession,
    file: UploadFile = File(...),
) -> PhotoUploadResult:
    """Téléverse (ou remplace) la photo d'un équipement."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )

    image = await lire_photo(file)
    assert image is not None  # File(...) : le fichier est obligatoire sur cette route
    old = eq.photo_chemin
    filename = ecrire_photo(*image)
    eq.photo_chemin = filename
    await db.commit()

    if old:
        (Path(settings.photos_dir) / old).unlink(missing_ok=True)

    return PhotoUploadResult(photo_url=build_photo_url(filename))


@router.delete("/equipments/{equipment_id}/photo", status_code=status.HTTP_204_NO_CONTENT)
async def delete_equipment_photo(
    equipment_id: int, _user: RequireStaff, db: DbSession
) -> None:
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    if eq.photo_chemin:
        _supprimer_photo(eq)
        await db.commit()


def _supprimer_photo(eq: Equipment) -> None:
    """Efface le fichier photo du disque et détache la référence. Ne commit pas."""
    if not eq.photo_chemin:
        return
    (Path(settings.photos_dir) / eq.photo_chemin).unlink(missing_ok=True)
    eq.photo_chemin = None


# --------------------------------------------------------------------------- #
# Archivage / suppression
# --------------------------------------------------------------------------- #
@router.post("/equipments/{equipment_id}/archive", response_model=EquipmentDetail)
async def archiver_equipment(
    equipment_id: int, user: RequireStaff, db: DbSession
) -> EquipmentDetail:
    """Sort du parc actif un équipement et tout son contenu (geste réversible)."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    await contenants.archiver_cascade(db, eq, True)
    await db.commit()
    await db.refresh(eq)
    return await _build_detail(db, eq, user.id)


@router.post("/equipments/{equipment_id}/desarchive", response_model=EquipmentDetail)
async def desarchiver_equipment(
    equipment_id: int, user: RequireStaff, db: DbSession
) -> EquipmentDetail:
    """Remet dans le parc actif un équipement et tout son contenu."""
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    # Un objet actif rangé dans un flight archivé serait invisible dans le Parc :
    # on remonte l'arbre d'abord.
    if eq.contenant_id is not None:
        parent = await db.get(Equipment, eq.contenant_id)
        if parent is not None and parent.archive:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Le flight qui contient cet objet est archivé : désarchivez-le d'abord.",
            )
    await contenants.archiver_cascade(db, eq, False)
    await db.commit()
    await db.refresh(eq)
    return await _build_detail(db, eq, user.id)


@router.delete("/equipments/{equipment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_equipment(
    equipment_id: int, _user: RequireAdmin, db: DbSession
) -> None:
    """Suppression définitive (Admin) : réservée aux fiches archivées et sans historique.

    L'archive est le filet de sécurité et la mémoire du vieux matériel : dès qu'un
    objet a été scanné, réparé ou sorti en prestation, on refuse de l'effacer pour
    ne pas trouer l'historique. Le `DELETE` sert aux fiches créées par erreur.
    """
    eq = await db.get(Equipment, equipment_id)
    if eq is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable."
        )
    if not eq.archive:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archivez cet objet avant de le supprimer définitivement.",
        )
    contenu = await db.scalar(
        select(Equipment.id).where(Equipment.contenant_id == equipment_id).limit(1)
    )
    if contenu is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ce flight contient encore du matériel. Videz-le d'abord.",
        )
    for modele, message in (
        (
            TicketReparation,
            "Cet objet a un historique de pannes : il reste archivé.",
        ),
        (LogScan, "Cet objet a un historique de scans : il reste archivé."),
        (
            AllocationPresta,
            "Cet objet a servi en prestation : il reste archivé.",
        ),
    ):
        trace = await db.scalar(
            select(modele.id).where(modele.equipment_id == equipment_id).limit(1)
        )
        if trace is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message)

    # Pas de ON DELETE vers `equipments` : on retire les extensions à la main (les
    # mouvements de quantité suivent la leur en cascade).
    for extension in (EquipmentQuantite, EquipmentLocation):
        await db.execute(
            extension.__table__.delete().where(
                extension.equipment_id == equipment_id
            )
        )
    _supprimer_photo(eq)
    await db.delete(eq)
    await db.commit()

# --------------------------------------------------------------------------- #
# Catégories / emplacements
# --------------------------------------------------------------------------- #
@router.get("/categories", response_model=list[CategorieRead])
async def list_categories(_user: CurrentUser, db: DbSession) -> list[CategorieRead]:
    """Tout l'arbre, à plat : le client le reconstruit avec `parent_id`."""
    tous_chemins = await chemins(db)
    result = await db.scalars(select(Categorie).order_by(Categorie.nom))
    return [
        CategorieRead(
            id=c.id,
            nom=c.nom,
            description=c.description,
            parent_id=c.parent_id,
            chemin=tous_chemins.get(c.id),
        )
        for c in result.all()
    ]


@router.get("/emplacements", response_model=list[EmplacementRead])
async def list_emplacements(_user: CurrentUser, db: DbSession) -> list[Emplacement]:
    result = await db.scalars(select(Emplacement).order_by(Emplacement.nom))
    return list(result.all())


async def _verifier_parent(
    db: DbSession, parent_id: int | None, emplacement_id: int | None
) -> None:
    """Refuse un parent inexistant ou qui créerait un cycle dans l'arbre de rangement."""
    if parent_id is None:
        return
    parent = await db.get(Emplacement, parent_id)
    if parent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Emplacement parent introuvable."
        )
    # Remonte la chaîne des parents : si on retombe sur l'emplacement édité,
    # le déplacement fermerait une boucle (A dans B dans A).
    courant: Emplacement | None = parent
    vus: set[int] = set()
    while courant is not None:
        if courant.id == emplacement_id or courant.id in vus:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Un emplacement ne peut pas être rangé dans lui-même.",
            )
        vus.add(courant.id)
        courant = (
            await db.get(Emplacement, courant.parent_id)
            if courant.parent_id is not None
            else None
        )


@router.post("/emplacements", response_model=EmplacementRead, status_code=201)
async def create_emplacement(
    payload: EmplacementCreate,
    _user: RequireStaff,
    db: DbSession,
) -> Emplacement:
    await _verifier_parent(db, payload.parent_id, None)
    emplacement = Emplacement(
        nom=payload.nom.strip(),
        zone_stockage=payload.zone_stockage,
        parent_id=payload.parent_id,
    )
    db.add(emplacement)
    await db.commit()
    await db.refresh(emplacement)
    return emplacement


@router.patch("/emplacements/{emplacement_id}", response_model=EmplacementRead)
async def update_emplacement(
    emplacement_id: int,
    payload: EmplacementUpdate,
    _user: RequireStaff,
    db: DbSession,
) -> Emplacement:
    emplacement = await db.get(Emplacement, emplacement_id)
    if emplacement is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Emplacement introuvable."
        )
    donnees = payload.model_dump(exclude_unset=True)
    if "nom" in donnees and donnees["nom"] is not None:
        emplacement.nom = donnees["nom"].strip()
    if "zone_stockage" in donnees:
        emplacement.zone_stockage = donnees["zone_stockage"]
    if "parent_id" in donnees:
        await _verifier_parent(db, donnees["parent_id"], emplacement.id)
        emplacement.parent_id = donnees["parent_id"]
    await db.commit()
    await db.refresh(emplacement)
    return emplacement


@router.delete("/emplacements/{emplacement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_emplacement(
    emplacement_id: int,
    _user: RequireStaff,
    db: DbSession,
) -> None:
    emplacement = await db.get(Emplacement, emplacement_id)
    if emplacement is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Emplacement introuvable."
        )
    enfant = await db.scalar(
        select(Emplacement).where(Emplacement.parent_id == emplacement_id)
    )
    if enfant is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cet emplacement contient des sous-emplacements et ne peut pas être supprimé.",
        )
    range_ici = await db.scalar(
        select(Equipment).where(Equipment.emplacement_id == emplacement_id)
    )
    if range_ici is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Du matériel est rangé ici : suppression impossible.",
        )
    # L'historique des scans garde son contexte texte : on détache juste la FK
    # pour ne pas bloquer la suppression d'un emplacement vide.
    logs = await db.scalars(
        select(LogScan).where(LogScan.emplacement_destination_id == emplacement_id)
    )
    for log in logs.all():
        log.emplacement_destination_id = None
    await db.delete(emplacement)
    await db.commit()
