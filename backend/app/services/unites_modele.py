"""Unités d'un ou plusieurs modèles vues depuis une prestation : lesquelles y sont déjà,
lesquelles peuvent s'y ajouter ou en sortir. Partagé par l'ajout par modèle (« − n + »)
et par l'ajout depuis un plan Vectorworks."""

from collections.abc import Iterable

from sqlalchemy import select, text

from app.deps import DbSession
from app.models import AllocationPresta, Equipment, EquipmentLocation, Fournisseur, Prestation
from app.models.enums import StatutAllocation
from app.services import disponibilite

#: Clé de `pg_advisory_xact_lock` réservée à l'ajout par modèle (2e clé = modele_id).
_VERROU_MODELE = 4201


async def location_map(db: DbSession) -> dict[int, tuple[int, str, str | None]]:
    """equipment_id → (fournisseur_id, fournisseur_nom, trigramme) pour le matériel loué.

    Sert au filtre interne/location et au regroupement par prestataire côté UI.
    """
    rows = await db.execute(
        select(
            EquipmentLocation.equipment_id, Fournisseur.id, Fournisseur.nom, Fournisseur.code
        ).join(Fournisseur, Fournisseur.id == EquipmentLocation.fournisseur_id)
    )
    return {eid: (fid, fnom, code) for eid, fid, fnom, code in rows.all()}


async def verrouiller(db: DbSession, modele_ids: Iterable[int]) -> None:
    """Sérialise le choix des unités de ces modèles jusqu'à la fin de la transaction.

    Toujours dans le même ordre : deux ajouts simultanés ne se bloquent pas l'un l'autre.
    """
    for modele_id in sorted(set(modele_ids)):
        await db.execute(
            text("SELECT pg_advisory_xact_lock(:k, :m)"), {"k": _VERROU_MODELE, "m": modele_id}
        )


class UnitesModele:
    """Unités d'un ensemble de modèles vues depuis une prestation."""

    def __init__(
        self,
        unites: list[Equipment],
        loc_map: dict[int, tuple[int, str, str | None]],
        allocs: dict[int, AllocationPresta],
        occ: dict[int, tuple[int, str]],
    ) -> None:
        self.unites = unites
        self.loc_map = loc_map
        self.allocs = allocs
        self.occ = occ

    def fournisseur(self, eq: Equipment) -> int | None:
        loc = self.loc_map.get(eq.id)
        return loc[0] if loc else None

    def ajoutable(self, eq: Equipment) -> bool:
        return (
            eq.id not in self.allocs
            and disponibilite.raison_blocage(eq) is None
            and eq.id not in self.occ
        )

    def candidates(self, fournisseur_id: int | None) -> list[Equipment]:
        """Unités ajoutables de ce fournisseur (None = BPM), dans l'ordre de choix."""
        return sorted(
            (
                eq
                for eq in self.unites
                if self.fournisseur(eq) == fournisseur_id and self.ajoutable(eq)
            ),
            key=lambda eq: (eq.contenant_id is not None, eq.nom, eq.barcode_uid),
        )

    def retirable(self, eq: Equipment) -> bool:
        """Toute allocation du modèle peut sortir de la prestation (non clôturée)."""
        return eq.id in self.allocs

    def retirable_libre(self, eq: Equipment) -> bool:
        """Planifiée et pas venue avec son flight : retrait sans risque."""
        alloc = self.allocs.get(eq.id)
        return (
            alloc is not None
            and alloc.statut == StatutAllocation.PLANIFIE
            and eq.contenant_id not in self.allocs
        )

    def rang_retrait(self, eq: Equipment) -> int:
        """Ordre du retrait forcé : libre, puis planifiée en flight, sortie, retournée."""
        if self.retirable_libre(eq):
            return 0
        return {
            StatutAllocation.PLANIFIE: 1,
            StatutAllocation.SORTI: 2,
            StatutAllocation.RETOURNE: 3,
        }[self.allocs[eq.id].statut]


async def unites_modele(
    db: DbSession, presta: Prestation, modele_ids: list[int]
) -> UnitesModele:
    unites = list(
        (
            await db.scalars(
                select(Equipment).where(
                    Equipment.modele_id.in_(modele_ids), Equipment.archive.is_(False)
                )
            )
        ).all()
    )
    allocs = {
        a.equipment_id: a
        for a in (
            await db.scalars(
                select(AllocationPresta).where(AllocationPresta.presta_id == presta.id)
            )
        ).all()
    }
    occ = await disponibilite.occupations(
        db, presta, [u.id for u in unites if u.id not in allocs]
    )
    return UnitesModele(unites, await location_map(db), allocs, occ)
