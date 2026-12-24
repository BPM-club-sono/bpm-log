"""Plan Vectorworks d'une prestation : à quel modèle du Parc correspond chaque type
d'objet, ce que le stock BPM couvre, et ce qui change d'un export à l'autre.

Le plan ne modifie jamais les allocations de lui-même. Seul l'ajout explicite en crée,
uniquement avec des unités BPM libres : le matériel loué reste un choix humain.
"""

import re
from collections import Counter, defaultdict
from collections.abc import Hashable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from uuid import uuid4

from sqlalchemy import func, select

from app.config import settings
from app.deps import DbSession
from app.models import (
    AllocationPresta,
    CorrespondancePlan,
    Equipment,
    EquipmentLocation,
    Membre,
    Modele,
    ObjetPlan,
    PlanMvr,
    Prestation,
)
from app.models.enums import GenreObjetPlan, StatutPrestation
from app.schemas.plan import EcartPlan, LignePlan, PlanRead
from app.services.erreurs import conflit, introuvable
from app.services.recherche import normaliser
from app.services.unites_modele import unites_modele, verrouiller

#: Deux positions plus proches que ça (mm) sont la même : l'export arrondit.
TOLERANCE_MM = 5.0

#: Genres jamais rapprochés du Parc : décor, et son posé à titre indicatif.
SANS_MODELE = frozenset({GenreObjetPlan.DECOR, GenreObjetPlan.SON})
_ORDRE = {
    g: i
    for i, g in enumerate(
        (
            GenreObjetPlan.PONT,
            GenreObjetPlan.PROJECTEUR,
            GenreObjetPlan.ECRAN,
            GenreObjetPlan.PRATICABLE,
            GenreObjetPlan.AUTRE,
            GenreObjetPlan.SON,
            GenreObjetPlan.DECOR,
        )
    )
}


# --- Fichier -----------------------------------------------------------------


def ecrire_fichier(contenu: bytes) -> str:
    """Range le MVR sous un nom unique et renvoie ce nom."""
    dossier = Path(settings.plans_dir)
    dossier.mkdir(parents=True, exist_ok=True)
    chemin = f"{uuid4().hex}.mvr"
    try:
        (dossier / chemin).write_bytes(contenu)
    except BaseException:
        effacer_fichier(chemin)
        raise
    return chemin


def effacer_fichier(chemin: str) -> None:
    (Path(settings.plans_dir) / chemin).unlink(missing_ok=True)


# --- Rapprochement avec le Parc ----------------------------------------------

#: « M29S-L100 », « H30D-C003 », « H30D-200 » (sans lettre : une longueur).
_PONT_PLAN = re.compile(r"^([a-z]{1,4}\d{2}[a-z]{0,2})-([lc]?)(\d{3})$")
_SERIE = re.compile(r"\b[a-z]{1,4}\d{2}[a-z]{0,2}\b")
_PIECE = re.compile(r"^[a-z]{1,4}\d{2}[a-z]{0,2}-([lc])(\d{3})\b")
#: « Longueur 0,71 m », « Longueur 1 m », « Longueur 1,00 m ».
_LONGUEUR = re.compile(r"\blongueur (\d+)(?:[.,](\d{1,2}))? ?m\b")
_ANGLE = re.compile(r"\bangle\b.*?\bc(\d{3})\b")
_DALLE = re.compile(r"\bdalle\b.*\b50 ?(?:cm)? ?[x*] ?50(?!\d)")


def cle_pont_plan(nom: str) -> tuple[str, str] | None:
    """(série, pièce) d'un pont du plan : `M29S-L100` → `("m29s", "l100")`."""
    m = _PONT_PLAN.match(normaliser(nom))
    return (m[1], f"{m[2] or 'l'}{m[3]}") if m else None


def cles_pont_parc(nom: str) -> set[tuple[str, str]]:
    """(série, pièce) qu'un modèle du Parc couvre, du nom de code (« H30V-L050 noire »)
    ou de la désignation du loueur (« TPM29S ou M29S Longueur 0,50 m alu »)."""
    n = normaliser(nom)
    if m := _PIECE.match(n):
        piece = f"{m[1]}{m[2]}"
    elif m := _LONGUEUR.search(n):
        piece = f"l{int(m[1]) * 100 + int((m[2] or '0').ljust(2, '0')):03d}"
    elif m := _ANGLE.search(n):
        piece = f"c{m[1]}"
    else:
        return set()
    # Les séries précèdent la pièce : « Sixty82 » après elle n'en est pas une.
    return {(s, piece) for s in _SERIE.findall(n[: m.end()]) if s != piece}


class _ModeleNomme(Protocol):
    id: int
    nom: str
    marque: str | None


class Rapprocheur:
    """Modèles du Parc rangés pour retrouver celui d'un type d'objet du plan."""

    def __init__(
        self, modeles: Iterable[_ModeleNomme], stock: dict[int, tuple[int, int]]
    ) -> None:
        """`stock` : modèle → (unités BPM, unités en tout, louées comprises)."""

        def rang(m: _ModeleNomme) -> tuple[int, int, int, str]:
            bpm, total = stock.get(m.id, (0, 0))
            return -bpm, -total, len(m.nom), m.nom

        self._par_nom: dict[str, list[_ModeleNomme]] = defaultdict(list)
        self._par_pont: dict[tuple[str, str], list[_ModeleNomme]] = defaultdict(list)
        self._dalles: list[_ModeleNomme] = []
        self._praticables: list[_ModeleNomme] = []
        # À égalité (« H30V-L050 » et « H30V-L050 noire »), celui que BPM a en plus grand
        # nombre, puis celui qu'on a le plus en base, puis le nom le plus court.
        for m in sorted(modeles, key=rang):
            nom = normaliser(m.nom)
            self._par_nom[nom].append(m)
            if m.marque:
                self._par_nom[f"{normaliser(m.marque)} {nom}"].append(m)
            for cle in cles_pont_parc(m.nom):
                self._par_pont[cle].append(m)
            if _DALLE.search(nom):
                self._dalles.append(m)
            if nom in {"pratos", "praticable"}:
                self._praticables.append(m)

    def trouver(self, genre: GenreObjetPlan, nom: str) -> int | None:
        """Id du modèle qui correspond à coup sûr, sinon None."""
        if genre in SANS_MODELE:
            return None
        trouves = self._par_nom.get(normaliser(nom), [])
        if not trouves and genre is GenreObjetPlan.PONT and (cle := cle_pont_plan(nom)):
            trouves = self._par_pont.get(cle, [])
        if not trouves and genre is GenreObjetPlan.ECRAN:
            trouves = self._dalles
        if not trouves and genre is GenreObjetPlan.PRATICABLE:
            trouves = self._praticables
        return trouves[0].id if trouves else None


# --- Comparaison de deux exports ---------------------------------------------


class _Objet(Protocol):
    uuid: str
    genre: GenreObjetPlan
    nom: str
    x: float
    y: float
    z: float


def comparer(avant: Iterable[_Objet], apres: Iterable[_Objet]) -> list[EcartPlan]:
    """Ce que le nouvel export change, par type d'objet.

    On apparie par identifiant. Si Vectorworks les a refaits, par type et position, puis
    par type seul : une pièce déplacée n'est pas une pièce retirée et une autre ajoutée.
    """

    def type_(o: _Objet) -> tuple[GenreObjetPlan, str]:
        return o.genre, o.nom

    def position(o: _Objet) -> tuple[int, int, int]:
        return tuple(round(v / TOLERANCE_MM) for v in (o.x, o.y, o.z))  # type: ignore

    restants_avant, restants_apres = list(avant), list(apres)
    deplaces: Counter = Counter()

    def apparier(cle) -> None:
        nonlocal restants_avant, restants_apres
        par_cle: dict[Hashable, list[_Objet]] = defaultdict(list)
        for o in restants_avant:
            par_cle[cle(o)].append(o)
        seuls = []
        for o in restants_apres:
            candidats = par_cle.get(cle(o))
            if not candidats:
                seuls.append(o)
                continue
            ancien = candidats.pop(0)
            if any(
                abs(a - b) > TOLERANCE_MM
                for a, b in ((ancien.x, o.x), (ancien.y, o.y), (ancien.z, o.z))
            ):
                deplaces[type_(o)] += 1
        restants_avant = [o for reste in par_cle.values() for o in reste]
        restants_apres = seuls

    apparier(lambda o: (type_(o), o.uuid))
    apparier(lambda o: (type_(o), position(o)))
    apparier(type_)

    ajoutes = Counter(type_(o) for o in restants_apres)
    retires = Counter(type_(o) for o in restants_avant)
    types = set(ajoutes) | set(retires) | set(deplaces)
    return [
        EcartPlan(
            genre=t[0], nom=t[1], ajoutes=ajoutes[t], retires=retires[t], deplaces=deplaces[t]
        )
        for t in sorted(types, key=lambda t: (_ORDRE[t[0]], t[1].lower()))
        if t[0] is not GenreObjetPlan.DECOR
    ]


# --- Lecture -----------------------------------------------------------------


@dataclass
class _Vue:
    lignes: list[LignePlan]
    #: Unités BPM à ajouter pour couvrir le plan, déjà réparties entre les lignes.
    a_ajouter: list[Equipment]
    decor: int


async def _types(db: DbSession, plan: PlanMvr):
    """(genre, nom, objets, unités, illisibles) par type d'objet du plan."""
    rows = await db.execute(
        select(
            ObjetPlan.genre,
            ObjetPlan.nom,
            func.count(),
            func.sum(ObjetPlan.quantite),
            func.count().filter(ObjetPlan.quantite == 0),
        )
        .where(ObjetPlan.plan_id == plan.id)
        .group_by(ObjetPlan.genre, ObjetPlan.nom)
    )
    return sorted(rows.all(), key=lambda r: (_ORDRE[r[0]], r[1].lower()))


async def _associer(db: DbSession, types) -> dict[tuple[GenreObjetPlan, str], tuple]:
    """Type d'objet → (modèle ou None, choisi à la main)."""
    choix = {
        (genre, nom): modele_id
        for genre, nom, modele_id in await db.execute(
            select(
                CorrespondancePlan.genre, CorrespondancePlan.nom, CorrespondancePlan.modele_id
            )
        )
    }
    modeles = {m.id: m for m in (await db.scalars(select(Modele))).all()}
    stock = {
        modele_id: (bpm, total)
        for modele_id, bpm, total in await db.execute(
            select(
                Equipment.modele_id,
                func.count().filter(EquipmentLocation.equipment_id.is_(None)),
                func.count(),
            )
            .outerjoin(EquipmentLocation, EquipmentLocation.equipment_id == Equipment.id)
            .where(Equipment.modele_id.is_not(None), Equipment.archive.is_(False))
            .group_by(Equipment.modele_id)
        )
    }
    rapprocheur = Rapprocheur(modeles.values(), stock)
    resultat = {}
    for genre, nom, *_ in types:
        cle = (genre, nom)
        if cle in choix and genre not in SANS_MODELE:
            resultat[cle] = (modeles.get(choix[cle]), True)
        else:
            resultat[cle] = (modeles.get(rapprocheur.trouver(genre, nom)), False)
    return resultat


async def _vue(db: DbSession, presta: Prestation, plan: PlanMvr, *, verrou: bool = False) -> _Vue:
    types = await _types(db, plan)
    assoc = await _associer(db, types)
    modele_ids = sorted({m.id for m, _ in assoc.values() if m is not None})
    if verrou:
        # Modèles d'abord, prestation ensuite, comme le « + » : l'ordre inverse s'interbloque.
        await verrouiller(db, modele_ids)
        # `populate_existing` : le statut a pu changer pendant l'attente des verrous.
        relue = await db.scalar(
            select(Prestation)
            .where(Prestation.id == presta.id)
            .with_for_update(key_share=True)
            .execution_options(populate_existing=True)
        )
        if relue is None:
            raise introuvable("Prestation introuvable.")
        if relue.statut == StatutPrestation.TERMINEE:
            raise conflit("Prestation clôturée : rouvre-la pour ajouter du matériel.")
    unites = await unites_modele(db, presta, modele_ids) if modele_ids else None

    # Deux types du plan peuvent viser le même modèle : ils se partagent ses unités.
    deja: Counter = Counter()
    libres: dict[int, list[Equipment]] = defaultdict(list)
    loueurs: dict[int, set[str]] = defaultdict(set)
    if unites is not None:
        for eq in unites.unites:
            if eq.id in unites.allocs:
                deja[eq.modele_id] += 1
            if loc := unites.loc_map.get(eq.id):
                loueurs[eq.modele_id].add(loc[1])
        for eq in unites.candidates(None):
            libres[eq.modele_id].append(eq)

    lignes: list[LignePlan] = []
    a_ajouter: list[Equipment] = []
    decor = 0
    derniere: dict[int, LignePlan] = {}
    for genre, nom, objets, prevu, illisibles in types:
        if genre is GenreObjetPlan.DECOR:
            decor += objets
            continue
        modele, memorise = assoc[(genre, nom)]
        n_deja = n_ajout = 0
        if modele is not None:
            n_deja = min(prevu, deja[modele.id])
            deja[modele.id] -= n_deja
            pris = libres[modele.id][: prevu - n_deja]
            del libres[modele.id][: len(pris)]
            a_ajouter += pris
            n_ajout = len(pris)
        ligne = LignePlan(
            genre=genre,
            nom=nom,
            objets=objets,
            prevu=prevu,
            illisibles=illisibles,
            ignore=memorise and modele is None,
            memorise=memorise,
            modele_id=modele.id if modele else None,
            modele_nom=modele.nom if modele else None,
            deja=n_deja,
            a_ajouter=n_ajout,
            manquant=prevu - n_deja - n_ajout if modele else 0,
            en_trop=0,
            loueurs=sorted(loueurs[modele.id]) if modele else [],
        )
        lignes.append(ligne)
        if modele is not None:
            derniere[modele.id] = ligne
    # Ce que toutes les lignes du modèle n'ont pas consommé est en trop, dit une seule fois.
    for modele_id, ligne in derniere.items():
        ligne.en_trop = deja[modele_id]
    return _Vue(lignes, a_ajouter, decor)


async def lire(db: DbSession, presta: Prestation, plan: PlanMvr) -> PlanRead:
    vue = await _vue(db, presta, plan)
    auteur = (
        await db.get(Membre, plan.importe_par_membre_id) if plan.importe_par_membre_id else None
    )
    nom_auteur = (
        " ".join(v for v in (auteur.prenom, auteur.nom) if v) or auteur.email if auteur else None
    )
    return PlanRead(
        nom_fichier=plan.nom_fichier,
        source=plan.source,
        importe_le=plan.importe_le,
        importe_par=nom_auteur,
        presta_datee=presta.date_debut is not None,
        lignes=vue.lignes,
        decor=vue.decor,
        ecarts=None if plan.ecarts is None else [EcartPlan(**e) for e in plan.ecarts],
    )


async def ajouter(db: DbSession, presta: Prestation, plan: PlanMvr) -> int:
    """Alloue les unités BPM libres qui manquent pour couvrir le plan. Sans commit."""
    vue = await _vue(db, presta, plan, verrou=True)
    db.add_all(
        AllocationPresta(presta_id=presta.id, equipment_id=eq.id, quantite=1)
        for eq in vue.a_ajouter
    )
    await db.flush()
    return len(vue.a_ajouter)
