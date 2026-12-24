"""La demande de devis à un loueur, tirée de la répartition d'un plan. Sans base : elle
ne lit que les lignes déjà calculées."""

from collections.abc import Iterable

from app.schemas.plan import (
    ArticleDemande,
    LigneLibre,
    LignePlan,
    ReferencePlan,
    ReferenceRetiree,
    RubriqueDemande,
)

SANS_RUBRIQUE = "Autres articles"


def code_publie(reference: ReferencePlan) -> str | None:
    """Le code de la déclinaison, sauf celui que le lecteur du catalogue a formé faute de
    mieux (« CABLE-DMX-5M ») : le loueur ne le connaît pas."""
    code = reference.declinaison_code
    fin = f"-{(reference.declinaison_libelle or '').replace(' ', '')}".upper()
    return None if code is None or code.upper().endswith(fin) else code


def contenu(
    lignes: Iterable[LignePlan], fournisseur_id: int
) -> tuple[list[RubriqueDemande], list[LigneLibre], list[ReferenceRetiree]]:
    """(articles par rubrique, lignes libres, références retirées) à demander à ce loueur.
    Les types du plan qui visent la même référence s'additionnent."""
    articles: dict[tuple[int, int | None], tuple[str, int, ArticleDemande]] = {}
    libres: list[LigneLibre] = []
    retirees: dict[str, int] = {}
    for ligne in lignes:
        r = ligne.reference
        if r is None or r.fournisseur_id != fournisseur_id or ligne.a_louer <= 0:
            continue
        if r.article_id is None:
            libres.append(LigneLibre(genre=ligne.genre, nom=ligne.nom, quantite=ligne.a_louer))
            continue
        if r.retiree:
            nom = ", ".join(v for v in (r.article_nom, r.declinaison_libelle) if v)
            retirees[nom] = retirees.get(nom, 0) + ligne.a_louer
            continue
        cle = (r.article_id, r.declinaison_id)
        if cle in articles:
            articles[cle][2].quantite += ligne.a_louer
            continue
        article = ArticleDemande(
            nom=r.article_nom,
            declinaison=r.declinaison_libelle,
            code=code_publie(r),
            url=r.url if r.url and r.url.startswith("https://") else None,
            quantite=ligne.a_louer,
        )
        articles[cle] = (r.rubrique or SANS_RUBRIQUE, r.declinaison_id or 0, article)

    rubriques: dict[str, list[ArticleDemande]] = {}
    # La rubrique « Autres » ferme la marche ; les longueurs restent dans l'ordre du site.
    for rubrique, _, article in sorted(
        articles.values(),
        key=lambda t: (t[0] == SANS_RUBRIQUE, t[0].lower(), t[2].nom.lower(), t[1]),
    ):
        rubriques.setdefault(rubrique, []).append(article)
    return (
        [RubriqueDemande(nom=nom, articles=liste) for nom, liste in rubriques.items()],
        libres,
        [ReferenceRetiree(nom=nom, quantite=n) for nom, n in retirees.items()],
    )
