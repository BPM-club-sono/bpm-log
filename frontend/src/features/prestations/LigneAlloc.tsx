import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Allocation } from "@/lib/types";
import { estHs, nomAlloc, nomAllocAffiche, STATUT_BLOQUANT } from "./presta";

/** Badge loueur : trigramme du fournisseur (« Loc. » sans code), à largeur fixe
 *  pour que les badges s'alignent d'une ligne à l'autre. Neutre : louer n'est pas
 *  une alerte. */
export function BadgeLocation({ code }: { code?: string | null }) {
  return (
    <span
      data-testid="badge-location"
      className="inline-block w-10 flex-none rounded-full bg-surface-muted px-1 py-0.5 text-center text-xs font-semibold text-fg-muted"
    >
      {code || "Loc."}
    </span>
  );
}

/** Badges d'une allocation : HS/Perdu/Réformé si l'unité est tombée, Location si louée. */
export function BadgesAlloc({ alloc }: { alloc: Allocation }) {
  return (
    <>
      {estHs(alloc) && (
        <span className="flex-none rounded-full bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger-fg">
          {STATUT_BLOQUANT[alloc.equipment_statut!]}
        </span>
      )}
      {alloc.equipment_externe && <BadgeLocation code={alloc.fournisseur_code} />}
    </>
  );
}

/**
 * Ligne d'allocation partagée par tous les écrans d'une prestation : nom,
 * badges, complément sous le nom, zone libre à droite (supprimer, +/−…).
 */
export function LigneAlloc({
  alloc,
  complement,
  droite,
  lien,
}: {
  alloc: Allocation;
  complement?: ReactNode;
  droite?: ReactNode;
  /** Nom et complément deviennent un lien (ex. vers la fiche équipement) ; la zone
   *  de droite reste à part (un bouton ne va pas dans un lien). */
  lien?: string;
}) {
  const texte = (
    <div className="min-w-0 flex-1">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <span className="min-w-0 flex-1 truncate">{nomAllocAffiche(alloc)}</span>
        <BadgesAlloc alloc={alloc} />
      </p>
      {complement}
    </div>
  );
  return (
    <li
      data-testid={`ligne-${nomAlloc(alloc)}`}
      className="flex items-center justify-between gap-3 py-3"
    >
      {lien ? (
        <Link to={lien} className="flex min-w-0 flex-1">
          {texte}
        </Link>
      ) : (
        texte
      )}
      {droite}
    </li>
  );
}
