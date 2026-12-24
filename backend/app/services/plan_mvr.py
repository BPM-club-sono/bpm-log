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
    ArticleFournisseur,
    CorrespondancePlan,
    DeclinaisonArticle,
    Equipment,
    EquipmentLocation,
    Fournisseur,
    Membre,
    Modele,
    ObjetPlan,
    PlanMvr,
    Prestation,
    ReferenceFournisseur,
    RepartitionPlan,
)
from app.models.enums import GenreObjetPlan, StatutPrestation
from app.schemas.plan import EcartPlan, LignePlan, PlanRead, ReferencePlan
from app.services import propositions
from app.services.erreurs import conflit, introuvable
from app.services.recherche import normaliser
from app.services.repartition import Besoin, Stock, repartir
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
    choix: dict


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


Cle = tuple[GenreObjetPlan, str]


async def _choix(db: DbSession) -> dict[Cle, CorrespondancePlan]:
    lignes = await db.scalars(
        select(CorrespondancePlan).execution_options(populate_existing=True)
    )
    return {(c.genre, c.nom): c for c in lignes}


async def _associer(
    db: DbSession, types, choix: dict[Cle, CorrespondancePlan]
) -> dict[Cle, tuple]:
    """Type d'objet → (modèle ou None, choisi à la main, ignoré)."""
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
        retenu = None if genre in SANS_MODELE else choix.get((genre, nom))
        if retenu is not None and retenu.ignore:
            resultat[genre, nom] = (None, True, True)
        elif retenu is not None and retenu.modele_id is not None:
            resultat[genre, nom] = (modeles.get(retenu.modele_id), True, False)
        else:
            modele = modeles.get(rapprocheur.trouver(genre, nom))
            resultat[genre, nom] = (modele, False, False)
    return resultat


async def _vue(db: DbSession, presta: Prestation, plan: PlanMvr, *, verrou: bool = False) -> _Vue:
    types = await _types(db, plan)
    choix = await _choix(db)
    assoc = await _associer(db, types, choix)
    modele_ids = sorted({m.id for m, *_ in assoc.values() if m is not None})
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

    dans_presta: Counter = Counter()
    louees: Counter = Counter()
    libres: dict[int, list[Equipment]] = defaultdict(list)
    loueurs: dict[int, set[str]] = defaultdict(set)
    possedees: Counter = Counter()
    if unites is not None:
        for eq in unites.unites:
            loc = unites.loc_map.get(eq.id)
            if loc:
                loueurs[eq.modele_id].add(loc[1])
            else:
                possedees[eq.modele_id] += 1
            if eq.id in unites.allocs:
                (louees if loc else dans_presta)[eq.modele_id] += 1
        for eq in unites.candidates(None):
            libres[eq.modele_id].append(eq)
    repartitions = {
        (r.genre, r.nom): r
        for r in await db.scalars(
            select(RepartitionPlan)
            .where(RepartitionPlan.presta_id == presta.id)
            .execution_options(populate_existing=True)
        )
    }

    listes = [t for t in types if t[0] is not GenreObjetPlan.DECOR]
    besoins = []
    for genre, nom, _, prevu, _ in listes:
        modele, _, ignore = assoc[genre, nom]
        repartition = repartitions.get((genre, nom))
        besoins.append(
            Besoin(
                modele_id=modele.id if modele else None,
                prevu=prevu,
                choix=repartition.bpm if repartition else None,
                hors_compte=ignore or genre in SANS_MODELE,
            )
        )
    parts = repartir(
        besoins,
        {m: Stock(dans_presta[m], len(libres[m]), louees[m]) for m in modele_ids},
    )

    lignes: list[LignePlan] = []
    a_ajouter: list[Equipment] = []
    for (genre, nom, objets, prevu, illisibles), part in zip(listes, parts, strict=True):
        modele, memorise, ignore = assoc[genre, nom]
        repartition = repartitions.get((genre, nom))
        if modele is not None and part.a_ajouter:
            a_ajouter += libres[modele.id][: part.a_ajouter]
            del libres[modele.id][: part.a_ajouter]
        lignes.append(
            LignePlan(
                genre=genre,
                nom=nom,
                objets=objets,
                prevu=prevu,
                illisibles=illisibles,
                ignore=ignore,
                memorise=memorise,
                modele_id=modele.id if modele else None,
                modele_nom=modele.nom if modele else None,
                **vars(part),
                bpm_parc=possedees[modele.id] if modele else 0,
                loueurs=sorted(loueurs[modele.id]) if modele else [],
                repartition_manuelle=repartition is not None and repartition.bpm is not None,
                repartition_perimee=repartition is not None and repartition.bpm is None,
            )
        )
    decor = sum(t[2] for t in types if t[0] is GenreObjetPlan.DECOR)
    return _Vue(lignes, a_ajouter, decor, choix)


async def _catalogue(db: DbSession):
    """Tout le catalogue, lu une fois : (articles rangés, lignes ORM, déclinaisons, loueurs)."""
    loueurs = {
        f.id: f
        for f in await db.scalars(
            select(Fournisseur).order_by(Fournisseur.favori.desc(), Fournisseur.nom)
        )
    }
    rang = {ident: i for i, ident in enumerate(loueurs)}
    articles = sorted(
        await db.scalars(select(ArticleFournisseur)),
        key=lambda a: (rang[a.fournisseur_id], a.nom.lower(), a.id),
    )
    declinaisons = {
        d.id: d
        for d in await db.scalars(select(DeclinaisonArticle).order_by(DeclinaisonArticle.id))
    }
    par_article: dict[int, list] = defaultdict(list)
    for d in declinaisons.values():
        par_article[d.article_id].append(
            propositions.Declinaison(d.id, d.code, d.libelle, d.retire_le is not None)
        )
    comparateur = propositions.Comparateur(
        propositions.Article(
            id=a.id,
            fournisseur_id=a.fournisseur_id,
            nom=a.nom,
            marque=a.marque,
            description=a.description,
            infos=a.infos,
            retire=a.retire_le is not None,
            declinaisons=tuple(par_article[a.id]),
        )
        for a in articles
    )
    return comparateur, {a.id: a for a in articles}, declinaisons, loueurs


async def _proposer(db: DbSession, vue: _Vue) -> bool:
    """Ajoute à chaque ligne ses propositions et la référence retenue. Vrai si aucun
    produit de loueur n'est disponible."""
    comparateur, articles, declinaisons, loueurs = await _catalogue(db)
    lies: dict[int, list[tuple[int, int | None]]] = defaultdict(list)
    for modele_id, article_id, declinaison_id in await db.execute(
        select(
            ReferenceFournisseur.modele_id,
            ReferenceFournisseur.article_id,
            ReferenceFournisseur.declinaison_id,
        ).where(ReferenceFournisseur.modele_id.in_({li.modele_id for li in vue.lignes}))
    ):
        lies[modele_id].append((article_id, declinaison_id))

    def reference(fournisseur_id, article_id, declinaison_id, p=None) -> ReferencePlan:
        article = articles.get(article_id)
        declinaison = declinaisons.get(declinaison_id)
        return ReferencePlan(
            fournisseur_id=fournisseur_id,
            fournisseur_nom=loueurs[fournisseur_id].nom,
            article_id=article.id if article else None,
            article_nom=article.nom if article else None,
            marque=article.marque if article else None,
            declinaison_id=declinaison.id if declinaison else None,
            declinaison_code=declinaison.code if declinaison else None,
            declinaison_libelle=declinaison.libelle if declinaison else None,
            url=article.url if article else None,
            rubrique=article.rubrique if article else None,
            confiance=p.confiance if p else None,
            motif=p.motif if p else None,
            retiree=bool(
                (article and article.retire_le) or (declinaison and declinaison.retire_le)
            ),
        )

    for ligne in vue.lignes:
        if ligne.ignore or ligne.genre in SANS_MODELE:
            continue
        ligne.propositions = [
            reference(
                articles[p.article_id].fournisseur_id, p.article_id, p.declinaison_id, p
            )
            for p in comparateur.proposer(ligne.nom, lies.get(ligne.modele_id, ()))
        ]
        retenu = vue.choix.get((ligne.genre, ligne.nom))
        if retenu is not None and retenu.fournisseur_id is not None:
            cle = (retenu.fournisseur_id, retenu.article_id, retenu.declinaison_id)
            ligne.reference = next(
                (
                    r
                    for r in ligne.propositions
                    if (r.fournisseur_id, r.article_id, r.declinaison_id) == cle
                ),
                None,
            ) or reference(*cle)
            ligne.reference_choisie = True
        else:
            ligne.reference = next(
                (r for r in ligne.propositions if r.confiance is propositions.Confiance.SUR),
                None,
            )
        ligne.a_choisir = ligne.a_louer > 0 and (
            ligne.reference is None or ligne.reference.retiree
        )
    return not any(a.retire_le is None for a in articles.values())


async def ligne(
    db: DbSession, presta: Prestation, plan: PlanMvr, genre: GenreObjetPlan, nom: str
) -> LignePlan | None:
    """La répartition d'un type, sans lire le catalogue : de quoi valider une écriture."""
    vue = await _vue(db, presta, plan)
    return next((x for x in vue.lignes if (x.genre, x.nom) == (genre, nom)), None)


async def lire(db: DbSession, presta: Prestation, plan: PlanMvr) -> PlanRead:
    vue = await _vue(db, presta, plan)
    catalogue_vide = await _proposer(db, vue)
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
        catalogue_vide=catalogue_vide,
    )


async def perimer_repartitions(db: DbSession, presta_id: int, objets: Iterable) -> None:
    """Un nouvel export qui change la quantité d'un type annule sa répartition à la main."""
    prevu: Counter = Counter()
    for o in objets:
        prevu[o.genre, o.nom] += o.quantite
    for r in await db.scalars(
        select(RepartitionPlan).where(
            RepartitionPlan.presta_id == presta_id, RepartitionPlan.bpm.is_not(None)
        )
    ):
        if prevu[r.genre, r.nom] != r.prevu:
            r.bpm = None


async def ajouter(db: DbSession, presta: Prestation, plan: PlanMvr) -> int:
    """Alloue les unités BPM libres qui manquent pour couvrir le plan. Sans commit."""
    vue = await _vue(db, presta, plan, verrou=True)
    db.add_all(
        AllocationPresta(presta_id=presta.id, equipment_id=eq.id, quantite=1)
        for eq in vue.a_ajouter
    )
    await db.flush()
    return len(vue.a_ajouter)
