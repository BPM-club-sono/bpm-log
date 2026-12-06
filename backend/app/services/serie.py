"""Numérotation des créations en série : « MH 7 », « MH 8 », « MH 9 »…

Un nom de série est exactement `f"{base} {n}"` (n entier, chiffres seulement).
Le numéro suivant est 1 + le plus grand n déjà pris, **archivés compris** (un nom
archivé ne doit pas être réattribué). La lecture et la création doivent être
sérialisées par base (verrou consultatif jusqu'au commit), sinon deux créations
simultanées prendraient les mêmes numéros.
"""

from collections.abc import Iterable

from sqlalchemy import select, text

from app.deps import DbSession
from app.models import Equipment

#: Clé de `pg_advisory_xact_lock` réservée à la numérotation (2e clé = hash de la base).
_VERROU_SERIE = 4202


def prochain_numero(noms: Iterable[str], base: str) -> int:
    """1 + max des n pour les noms exactement `f"{base} {n}"`, 1 si aucun."""
    prefixe = f"{base} "
    maxi = 0
    for nom in noms:
        suffixe = nom[len(prefixe) :] if nom.startswith(prefixe) else ""
        if suffixe.isascii() and suffixe.isdigit():
            maxi = max(maxi, int(suffixe))
    return maxi + 1


async def noms_serie(db: DbSession, base: str, nombre: int) -> list[str]:
    """Les `nombre` prochains noms libres pour `base` (verrou pris jusqu'au commit)."""
    base = base.strip()
    await db.execute(
        text("SELECT pg_advisory_xact_lock(:k, hashtext(:base))"),
        {"k": _VERROU_SERIE, "base": base},
    )
    noms = (
        await db.scalars(
            select(Equipment.nom).where(Equipment.nom.startswith(base + " ", autoescape=True))
        )
    ).all()
    debut = prochain_numero(noms, base)
    return [f"{base} {k}" for k in range(debut, debut + nombre)]


#: Longueur max d'un nom court (colonne `nom_court`).
LONGUEUR_NOM_COURT = 24


def noms_courts_serie(base: str, noms: list[str], nom_court: str | None) -> list[str | None]:
    """Nom court de chaque fiche d'une série, numéroté exactement comme son nom.

    « MH 7 » → « MHc 7 » : le suffixe du nom (après `base`) est recopié. Fiche seule
    (`noms == [base]`) : le nom court tel quel. Lève `ValueError` s'il dépasse 24.
    """
    if not nom_court:
        return [None] * len(noms)
    base = base.strip()
    resultat = []
    for nom in noms:
        court = nom_court + nom[len(base) :] if nom.startswith(base) else nom_court
        if len(court) > LONGUEUR_NOM_COURT:
            raise ValueError(
                f"Le nom court « {court} » dépasse {LONGUEUR_NOM_COURT} caractères "
                "une fois numéroté : raccourcis-le."
            )
        resultat.append(court)
    return resultat
