"""Mise à jour du catalogue d'un fournisseur depuis son site.

Rien n'est effacé : un produit ou une déclinaison disparus reçoivent `retire_le`. Chaque fiche
est validée à part, une interruption reprend donc où elle en était. Les modèles du Parc ne
sont jamais touchés.
"""

import asyncio
import logging
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session_factory
from app.models import ArticleFournisseur, DeclinaisonArticle, EtatCatalogue, Fournisseur
from app.models.enums import RoleMembre
from app.services.catalogue import LECTEURS
from app.services.catalogue.base import EntreePlan, FicheLue, FormeInattendue, Lecteur
from app.services.catalogue.plan import lire_produits
from app.services.catalogue.reseau import Client, ErreurLecture
from app.services.push import notify_role

logger = logging.getLogger("bpm.catalogue")

#: Part des produits actifs connus que le plan du site doit encore annoncer.
PART_MINIMALE = 0.8
#: Fiches illisibles tolérées : au moins ce nombre, ou 10 % de celles à lire.
ILLISIBLES_TOLEREES = 10
#: Une fiche connue qui perd d'un coup l'un de ces champs est suspecte.
CHAMPS_SURVEILLES = {"description": "description", "infos": "infos", "declinaisons": "déclinaisons"}
#: Fiches inchangées relues pour juger, quand la nuit n'en compte pas assez de saines.
TEMOINS = 5
TEMOINS_SUFFISANTS = 3

_tache: asyncio.Task | None = None
_a_faire: set[int] = set()


class ErreurMaj(Exception):
    pass


async def _etat(db: AsyncSession, fournisseur_id: int) -> EtatCatalogue:
    etat = await db.get(EtatCatalogue, fournisseur_id, populate_existing=True)
    if etat is None:
        etat = EtatCatalogue(fournisseur_id=fournisseur_id)
        db.add(etat)
    return etat


async def _correspondant(
    db: AsyncSession, fournisseur_id: int, url: str, ref: str
) -> ArticleFournisseur | None:
    """L'article que décrit cette fiche : même identifiant, sinon même adresse (une fiche
    recréée reste le même produit, et les liens des modèles la suivent)."""
    du_fournisseur = select(ArticleFournisseur).where(
        ArticleFournisseur.fournisseur_id == fournisseur_id
    )
    article = await db.scalar(du_fournisseur.where(ArticleFournisseur.ref_externe == ref))
    if article is not None:
        return article
    return await db.scalar(
        du_fournisseur.where(ArticleFournisseur.url == url)
        .order_by(ArticleFournisseur.retire_le.is_(None).desc(), ArticleFournisseur.lu_le.desc())
        .limit(1)
    )


async def _declinaisons(db: AsyncSession, article_id: int, lues: tuple) -> None:
    connues = {
        d.code: d
        for d in await db.scalars(
            select(DeclinaisonArticle).where(DeclinaisonArticle.article_id == article_id)
        )
    }
    paires = [(lue, connues.pop(lue.code, None)) for lue in lues]
    for lue, declinaison in paires:
        if declinaison is None:
            # Même longueur sous un autre code : la même pièce, ses liens restent.
            code = next((c for c, d in connues.items() if d.libelle == lue.libelle), None)
            declinaison = connues.pop(code, None)
            if declinaison is None:
                declinaison = DeclinaisonArticle(article_id=article_id, code=lue.code)
                db.add(declinaison)
            elif not lue.forme:
                declinaison.code = lue.code
        declinaison.libelle = lue.libelle
        declinaison.retire_le = None
    for disparue in connues.values():
        disparue.retire_le = disparue.retire_le or datetime.now(UTC)


async def _enregistrer(
    db: AsyncSession, fournisseur_id: int, entree: EntreePlan, fiche: FicheLue
) -> None:
    article = await _correspondant(db, fournisseur_id, entree.url, fiche.ref_externe)
    if article is None:
        article = ArticleFournisseur(fournisseur_id=fournisseur_id)
        db.add(article)
    for champ in (
        "ref_externe",
        "nom",
        "marque",
        "sous_titre",
        "description",
        "infos",
        "rubrique",
        "poids",
        "longueur",
        "largeur",
        "hauteur",
    ):
        setattr(article, champ, getattr(fiche, champ))
    article.url = entree.url
    article.modifie_le = entree.modifie_le
    article.lu_le = datetime.now(UTC)
    article.retire_le = None
    await db.flush()
    await _declinaisons(db, article.id, fiche.declinaisons)


async def _champs_remplis(db: AsyncSession, fournisseur_id: int) -> dict[int, set[str]]:
    avec_declinaisons = set(
        await db.scalars(
            select(DeclinaisonArticle.article_id)
            .join(ArticleFournisseur)
            .where(
                ArticleFournisseur.fournisseur_id == fournisseur_id,
                DeclinaisonArticle.retire_le.is_(None),
            )
        )
    )
    lignes = await db.execute(
        select(
            ArticleFournisseur.id,
            ArticleFournisseur.description.is_not(None),
            ArticleFournisseur.infos.is_not(None),
        ).where(ArticleFournisseur.fournisseur_id == fournisseur_id)
    )
    return {
        ident: {
            champ
            for champ, rempli in zip(
                CHAMPS_SURVEILLES, (description, infos, ident in avec_declinaisons), strict=True
            )
            if rempli
        }
        for ident, description, infos in lignes.all()
    }


async def _synchroniser(
    db: AsyncSession, fournisseur_id: int, lecteur: Lecteur, client: Client
) -> None:
    entrees = await lire_produits(lecteur, client)
    # Deux articles à la même adresse : l'actif, puis le dernier lu, l'emporte.
    connus = {
        a.url: a
        for a in sorted(
            await db.scalars(
                select(ArticleFournisseur).where(
                    ArticleFournisseur.fournisseur_id == fournisseur_id
                )
            ),
            key=lambda a: (a.retire_le is None, a.lu_le),
        )
    }
    actifs = sum(a.retire_le is None for a in connus.values())
    if not entrees or len(entrees) < PART_MINIMALE * actifs:
        raise ErreurMaj(
            f"Plan du site incomplet : {len(entrees)} produits annoncés pour {actifs} connus. "
            "Rien n'a été retiré."
        )

    remplis = await _champs_remplis(db, fournisseur_id)
    a_lire, inchangees = [], []
    for entree in entrees:
        article = connus.get(entree.url)
        if article is None or entree.modifie_le is None or article.modifie_le != entree.modifie_le:
            a_lire.append(entree)
        else:
            article.retire_le = None
            inchangees.append((entree.url, remplis.get(article.id, set())))
    # Les adresses inconnues d'abord : un produit renommé est retrouvé avant qu'un autre,
    # posé à son ancienne adresse, ne soit pris pour lui.
    a_lire.sort(key=lambda e: e.url in connus)
    etat = await _etat(db, fournisseur_id)
    etat.nb_a_lire = len(a_lire)
    await db.commit()

    illisibles = 0
    inconnue_illisible = False
    # Par champ surveillé : fiches qui l'avaient, et parmi elles celles qui l'ont perdu.
    avaient: Counter[str] = Counter()
    perdu: Counter[str] = Counter()
    suspectes: list[tuple[EntreePlan, FicheLue]] = []
    temoins: dict[str, FicheLue | None] = {}

    def illisible(entree: EntreePlan, exc: Exception) -> None:
        nonlocal illisibles, inconnue_illisible
        logger.warning("Fiche illisible %s : %s", entree.url, exc)
        illisibles += 1
        inconnue_illisible |= entree.url not in connus
        if illisibles > max(ILLISIBLES_TOLEREES, len(a_lire) // 10):
            raise ErreurMaj(
                f"Trop de fiches illisibles ({illisibles}), mise à jour arrêtée. "
                f"Dernière : {entree.url}"
            ) from exc

    async def enregistrer(entree: EntreePlan, fiche: FicheLue) -> None:
        # Un refus de la base (caractère NUL…) ne doit pas bloquer les fiches suivantes.
        try:
            async with db.begin_nested():
                await _enregistrer(db, fournisseur_id, entree, fiche)
        except (SQLAlchemyError, ValueError) as exc:
            illisible(entree, exc)

    async def temoin(url: str) -> FicheLue | None:
        if url not in temoins:
            try:
                temoins[url] = lecteur.lire_fiche(await client.lire(url))
            except (ErreurLecture, FormeInattendue):
                temoins[url] = None
        return temoins[url]

    def forme_changee(champ: str) -> ErreurMaj:
        return ErreurMaj(
            f"La forme des fiches semble avoir changé : {CHAMPS_SURVEILLES[champ]} manque sur "
            f"{perdu[champ]} fiches sur {avaient[champ]}. Les anciennes versions sont gardées."
        )

    for lus, entree in enumerate(a_lire, 1):
        try:
            fiche = lecteur.lire_fiche(await client.lire(entree.url))
        except (ErreurLecture, FormeInattendue) as exc:
            illisible(entree, exc)
        else:
            article = await _correspondant(db, fournisseur_id, entree.url, fiche.ref_externe)
            avant = remplis.get(article.id, set()) if article else set()
            manquants = {champ for champ in avant if not getattr(fiche, champ)}
            avaient.update(avant)
            perdu.update(manquants)
            if manquants:
                suspectes.append((entree, fiche))
                # Déjà la majorité de tout ce qui est à lire : inutile de continuer.
                for champ in manquants:
                    if perdu[champ] > max(ILLISIBLES_TOLEREES, len(a_lire) // 2):
                        raise forme_changee(champ)
            else:
                await enregistrer(entree, fiche)
        etat.nb_lus = lus
        await db.commit()

    # Une fiche peut perdre un champ pour de bon ; la plupart à la fois, non.
    for champ in list(perdu):
        if avaient[champ] - perdu[champ] < TEMOINS_SUFFISANTS:
            urls = [url for url, champs in inchangees if champ in champs][:TEMOINS]
            for url in urls:
                if fiche := await temoin(url):
                    avaient[champ] += 1
                    perdu[champ] += not getattr(fiche, champ)
        if avaient[champ] >= TEMOINS_SUFFISANTS and 2 * perdu[champ] > avaient[champ]:
            raise forme_changee(champ)
    for entree, fiche in suspectes:
        await enregistrer(entree, fiche)

    if not inconnue_illisible:
        annonces = {e.url for e in entrees}
        vues: set[str] = set()
        for article in await db.scalars(
            select(ArticleFournisseur)
            .where(
                ArticleFournisseur.fournisseur_id == fournisseur_id,
                ArticleFournisseur.retire_le.is_(None),
            )
            .order_by(ArticleFournisseur.lu_le.desc())
            .execution_options(populate_existing=True)
        ):
            if article.url not in annonces or article.url in vues:
                article.retire_le = datetime.now(UTC)
            vues.add(article.url)
    await db.commit()

    if a_lire and illisibles == len(a_lire):
        # Une seule page cassée, les autres se lisant, n'est pas une panne.
        if illisibles > 1 or not any(
            [await temoin(url) for url, _ in inchangees[:TEMOINS]]
        ):
            raise ErreurMaj(f"Aucune des {illisibles} fiches à lire n'a pu l'être.")


async def mettre_a_jour(
    db: AsyncSession,
    fournisseur_id: int,
    client_factory: Callable[[frozenset[str]], Client] = Client,
) -> None:
    fournisseur = await db.get(Fournisseur, fournisseur_id)
    if fournisseur is None or fournisseur.catalogue not in LECTEURS:
        return
    lecteur, nom = LECTEURS[fournisseur.catalogue], fournisseur.nom

    etat = await _etat(db, fournisseur_id)
    etat.debut, etat.fin, etat.erreur = datetime.now(UTC), None, None
    etat.nb_lus = etat.nb_a_lire = 0
    await db.commit()

    try:
        async with client_factory(lecteur.hotes) as client:
            await _synchroniser(db, fournisseur_id, lecteur, client)
        etat = await _etat(db, fournisseur_id)
        etat.dernier_succes = datetime.now(UTC)
        etat.alerte_envoyee = False
        etat.fin = datetime.now(UTC)
        await db.commit()
    except Exception as exc:  # noqa: BLE001 - tout échec doit se voir à l'écran
        logger.exception("Mise à jour du catalogue de %s en échec", nom)
        await db.rollback()
        etat = await _etat(db, fournisseur_id)
        if isinstance(exc, (ErreurMaj, ErreurLecture, FormeInattendue)):
            etat.erreur = str(exc)
        else:
            etat.erreur = "Erreur inattendue (voir les journaux du serveur)."
        etat.fin = datetime.now(UTC)
        prevenir, etat.alerte_envoyee = not etat.alerte_envoyee, True
        message = etat.erreur
        await db.commit()
        if prevenir:
            await notify_role(
                db,
                RoleMembre.ADMIN,
                title=f"Catalogue {nom} : mise à jour en échec",
                body=message,
                url=f"/fournisseurs/{fournisseur_id}/catalogue",
                tag=f"catalogue-{fournisseur_id}",
            )


def en_cours(fournisseur_id: int | None = None) -> bool:
    """Sans argument : y a-t-il une mise à jour en route, quelle qu'elle soit ?"""
    if _tache is None or _tache.done():
        return False
    return fournisseur_id is None or fournisseur_id in _a_faire


async def _executer(fournisseur_ids: list[int]) -> None:
    for fournisseur_id in fournisseur_ids:
        async with async_session_factory() as db:
            await mettre_a_jour(db, fournisseur_id)
        _a_faire.discard(fournisseur_id)


def lancer(fournisseur_ids: list[int]) -> bool:
    """Démarre en tâche de fond. Faux si une mise à jour tourne déjà : une seule à la fois."""
    global _tache
    if en_cours():
        return False
    _a_faire.clear()
    _a_faire.update(fournisseur_ids)
    _tache = asyncio.create_task(_executer(fournisseur_ids))
    return True


def arreter() -> None:
    if _tache is not None:
        _tache.cancel()


async def nuit() -> None:
    async with async_session_factory() as db:
        ids = (
            await db.scalars(select(Fournisseur.id).where(Fournisseur.catalogue.in_(LECTEURS)))
        ).all()
    if ids:
        lancer(list(ids))
