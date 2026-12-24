"""Catalogues en ligne des fournisseurs et liens vers les modèles du Parc.

Recherche et état : Staff. Lancer une mise à jour : Admin. Les liens d'un modèle se lisent par
tous : le terrain ouvre la fiche en ligne depuis un équipement.
"""

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, select

from app.config import settings
from app.deps import CurrentUser, DbSession
from app.models import (
    ArticleFournisseur,
    DeclinaisonArticle,
    EtatCatalogue,
    Fournisseur,
    Modele,
    ReferenceFournisseur,
)
from app.routers.modeles import ajouter_modele, lire_modele
from app.schemas.catalogue import (
    ArticleDetail,
    ArticleResume,
    ArticlesPage,
    DeclinaisonRead,
    EtatCatalogueRead,
    LecteurRead,
    ModeleDepuisArticle,
    ModeleLie,
    ReferenceCreate,
    ReferenceRead,
)
from app.schemas.equipment import ModeleCreate, ModeleRead
from app.security.rbac import RequireAdmin, RequireStaff
from app.services.catalogue import LECTEURS, maj
from app.services.erreurs import conflit, introuvable, modele_or_404
from app.services.recherche import filtre_recherche

router = APIRouter(tags=["catalogue"])


async def _article_or_404(db: DbSession, article_id: int) -> ArticleFournisseur:
    article = await db.get(ArticleFournisseur, article_id)
    if article is None:
        raise introuvable("Article introuvable.")
    return article


async def _fournisseur_or_404(db: DbSession, fournisseur_id: int) -> Fournisseur:
    fournisseur = await db.get(Fournisseur, fournisseur_id)
    if fournisseur is None:
        raise introuvable("Fournisseur introuvable.")
    return fournisseur


async def _declinaison_de(
    db: DbSession, article: ArticleFournisseur, declinaison_id: int | None
) -> DeclinaisonArticle | None:
    if declinaison_id is None:
        return None
    declinaison = await db.get(DeclinaisonArticle, declinaison_id)
    if declinaison is None or declinaison.article_id != article.id:
        raise introuvable("Déclinaison introuvable pour cet article.")
    return declinaison


async def _lier(
    db: DbSession,
    modele_id: int,
    article: ArticleFournisseur,
    declinaison: DeclinaisonArticle | None,
) -> None:
    """Un modèle a au plus une référence par fournisseur : la refaire la remplace."""
    reference = await db.scalar(
        select(ReferenceFournisseur).where(
            ReferenceFournisseur.modele_id == modele_id,
            ReferenceFournisseur.fournisseur_id == article.fournisseur_id,
        )
    )
    if reference is None:
        reference = ReferenceFournisseur(
            modele_id=modele_id, fournisseur_id=article.fournisseur_id
        )
        db.add(reference)
    reference.article_id = article.id
    reference.declinaison_id = declinaison.id if declinaison else None


async def _references(db: DbSession, modele_id: int) -> list[ReferenceRead]:
    lignes = await db.execute(
        select(ReferenceFournisseur, Fournisseur.nom, ArticleFournisseur, DeclinaisonArticle)
        .join(Fournisseur, Fournisseur.id == ReferenceFournisseur.fournisseur_id)
        .join(ArticleFournisseur, ArticleFournisseur.id == ReferenceFournisseur.article_id)
        .outerjoin(
            DeclinaisonArticle, DeclinaisonArticle.id == ReferenceFournisseur.declinaison_id
        )
        .where(ReferenceFournisseur.modele_id == modele_id)
        .order_by(Fournisseur.nom)
    )
    return [
        ReferenceRead(
            fournisseur_id=reference.fournisseur_id,
            fournisseur_nom=fournisseur_nom,
            article_id=article.id,
            article_nom=article.nom,
            url=article.url,
            retire_le=article.retire_le or (declinaison.retire_le if declinaison else None),
            declinaison_id=declinaison.id if declinaison else None,
            declinaison_code=declinaison.code if declinaison else None,
            declinaison_libelle=declinaison.libelle if declinaison else None,
        )
        for reference, fournisseur_nom, article, declinaison in lignes.all()
    ]


@router.get("/catalogue/lecteurs", response_model=list[LecteurRead])
async def list_lecteurs(_user: RequireStaff) -> list[LecteurRead]:
    return [LecteurRead(cle=lecteur.cle, nom=lecteur.nom) for lecteur in LECTEURS.values()]


@router.get("/catalogue/articles", response_model=ArticlesPage)
async def list_articles(
    _user: RequireStaff,
    db: DbSession,
    q: str | None = Query(default=None, description="Nom, marque, code ou rubrique"),
    fournisseur_id: int | None = None,
    retires: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
) -> ArticlesPage:
    codes = (
        select(func.string_agg(DeclinaisonArticle.code, " "))
        .where(
            DeclinaisonArticle.article_id == ArticleFournisseur.id,
            DeclinaisonArticle.retire_le.is_(None),
        )
        .scalar_subquery()
    )
    conditions = []
    if fournisseur_id is not None:
        conditions.append(ArticleFournisseur.fournisseur_id == fournisseur_id)
    if not retires:
        conditions.append(ArticleFournisseur.retire_le.is_(None))
    recherche = filtre_recherche(
        q, ArticleFournisseur.nom, ArticleFournisseur.marque, ArticleFournisseur.rubrique, codes
    )
    if recherche is not None:
        conditions.append(recherche)
    total = await db.scalar(
        select(func.count()).select_from(ArticleFournisseur).where(*conditions)
    )
    articles = await db.scalars(
        select(ArticleFournisseur)
        .where(*conditions)
        .order_by(ArticleFournisseur.nom, ArticleFournisseur.id)
        .limit(limit)
    )
    return ArticlesPage(
        total=total or 0, articles=[ArticleResume.model_validate(a) for a in articles]
    )


@router.get("/catalogue/articles/{article_id}", response_model=ArticleDetail)
async def get_article(article_id: int, _user: RequireStaff, db: DbSession) -> ArticleDetail:
    article = await _article_or_404(db, article_id)
    fournisseur = await _fournisseur_or_404(db, article.fournisseur_id)
    declinaisons = await db.scalars(
        select(DeclinaisonArticle)
        .where(DeclinaisonArticle.article_id == article.id)
        .order_by(DeclinaisonArticle.id)
    )
    modeles = await db.execute(
        select(Modele.id, Modele.nom, ReferenceFournisseur.declinaison_id)
        .join(ReferenceFournisseur, ReferenceFournisseur.modele_id == Modele.id)
        .where(ReferenceFournisseur.article_id == article.id)
        .order_by(Modele.nom)
    )
    champs = {
        champ: getattr(article, champ)
        for champ in ArticleDetail.model_fields
        if champ not in ("fournisseur_nom", "declinaisons", "modeles")
    }
    return ArticleDetail(
        **champs,
        fournisseur_nom=fournisseur.nom,
        declinaisons=[DeclinaisonRead.model_validate(d) for d in declinaisons],
        modeles=[
            ModeleLie(modele_id=i, modele_nom=n, declinaison_id=d) for i, n, d in modeles.all()
        ],
    )


@router.post(
    "/catalogue/articles/{article_id}/modele",
    response_model=ModeleRead,
    status_code=status.HTTP_201_CREATED,
)
async def creer_modele_depuis_article(
    article_id: int, payload: ModeleDepuisArticle, _user: RequireStaff, db: DbSession
) -> ModeleRead:
    article = await _article_or_404(db, article_id)
    declinaison = await _declinaison_de(db, article, payload.declinaison_id)
    nom = payload.nom or " ".join(
        filter(None, [article.nom, declinaison.libelle if declinaison else None])
    )
    modele = await ajouter_modele(
        db,
        ModeleCreate(
            nom=nom[:120],
            marque=article.marque,
            categorie_id=payload.categorie_id,
            description=(article.description or "")[:20_000] or None,
        ),
    )
    # Poids et cotes d'une fiche à déclinaisons ne disent pas de quelle pièce il s'agit ;
    # le lecteur les laisse alors vides.
    modele.poids = article.poids
    modele.longueur = article.longueur
    modele.largeur = article.largeur
    modele.hauteur = article.hauteur
    await _lier(db, modele.id, article, declinaison)
    await db.commit()
    await db.refresh(modele)
    return await lire_modele(db, modele)


@router.get("/modeles/{modele_id}/references", response_model=list[ReferenceRead])
async def list_references(
    modele_id: int, _user: CurrentUser, db: DbSession
) -> list[ReferenceRead]:
    await modele_or_404(db, modele_id)
    return await _references(db, modele_id)


@router.put("/modeles/{modele_id}/references", response_model=list[ReferenceRead])
async def lier_modele(
    modele_id: int, payload: ReferenceCreate, _user: RequireStaff, db: DbSession
) -> list[ReferenceRead]:
    await modele_or_404(db, modele_id)
    article = await _article_or_404(db, payload.article_id)
    declinaison = await _declinaison_de(db, article, payload.declinaison_id)
    await _lier(db, modele_id, article, declinaison)
    await db.commit()
    return await _references(db, modele_id)


@router.delete(
    "/modeles/{modele_id}/references/{fournisseur_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delier_modele(
    modele_id: int, fournisseur_id: int, _user: RequireStaff, db: DbSession
) -> None:
    reference = await db.scalar(
        select(ReferenceFournisseur).where(
            ReferenceFournisseur.modele_id == modele_id,
            ReferenceFournisseur.fournisseur_id == fournisseur_id,
        )
    )
    if reference is None:
        raise introuvable("Ce modèle n'est pas lié à ce fournisseur.")
    await db.delete(reference)
    await db.commit()


@router.get("/fournisseurs/{fournisseur_id}/catalogue", response_model=EtatCatalogueRead)
async def etat_catalogue(
    fournisseur_id: int, _user: RequireStaff, db: DbSession
) -> EtatCatalogueRead:
    fournisseur = await _fournisseur_or_404(db, fournisseur_id)
    # Avant l'état : une tâche qui finit entre les deux passerait sinon pour interrompue.
    en_cours = maj.en_cours(fournisseur_id)
    etat = await db.get(EtatCatalogue, fournisseur_id, populate_existing=True)
    nb = await db.scalar(
        select(func.count())
        .select_from(ArticleFournisseur)
        .where(
            ArticleFournisseur.fournisseur_id == fournisseur_id,
            ArticleFournisseur.retire_le.is_(None),
        )
    )
    champs = {}
    if etat is not None:
        champs = {
            champ: getattr(etat, champ)
            for champ in ("debut", "fin", "dernier_succes", "nb_a_lire", "nb_lus", "erreur")
        }
        # Commencée, pas finie, et plus rien ne tourne : le serveur a redémarré en route.
        if etat.debut and not etat.fin and not en_cours:
            champs["erreur"] = "La dernière mise à jour a été interrompue."
    return EtatCatalogueRead(
        fournisseur_id=fournisseur_id,
        catalogue=fournisseur.catalogue,
        sync_active=settings.catalogue_sync,
        en_cours=en_cours,
        nb_articles=nb or 0,
        **champs,
    )


@router.post(
    "/fournisseurs/{fournisseur_id}/catalogue/maj", status_code=status.HTTP_202_ACCEPTED
)
async def lancer_maj(fournisseur_id: int, _user: RequireAdmin, db: DbSession) -> None:
    fournisseur = await _fournisseur_or_404(db, fournisseur_id)
    if not settings.catalogue_sync:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La mise à jour des catalogues est éteinte (CATALOGUE_SYNC).",
        )
    if fournisseur.catalogue not in LECTEURS:
        raise conflit("Ce fournisseur n'a pas de catalogue en ligne.")
    if not maj.lancer([fournisseur_id]):
        raise conflit("Une mise à jour est déjà en cours.")
