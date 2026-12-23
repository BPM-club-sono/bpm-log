import type { Allocation } from "@/lib/types";
import { estHs, STATUT_BLOQUANT } from "./presta";

/** Provenance d'un matériel loué : trigramme du loueur (« Loc. » sans code). Neutre :
 *  louer n'est pas une alerte. */
export function BadgeLocation({ code }: { code?: string | null }) {
  return (
    <span
      data-testid="badge-location"
      className="inline-flex h-5 min-w-10 flex-none items-center justify-center rounded-full bg-surface-muted px-1.5 text-xs font-semibold text-fg-muted"
    >
      {code || "Loc."}
    </span>
  );
}

export function BadgeHs({ label }: { label: string }) {
  return (
    <span className="inline-flex h-5 flex-none items-center rounded-full bg-danger-soft px-1.5 text-xs font-semibold text-danger-fg">
      {label}
    </span>
  );
}

/** Badges d'une allocation : HS/Perdu/Réformé si l'unité est tombée, loueur si louée. */
export function BadgesAlloc({ alloc }: { alloc: Allocation }) {
  return (
    <>
      {estHs(alloc) && <BadgeHs label={STATUT_BLOQUANT[alloc.equipment_statut!]!} />}
      {alloc.equipment_externe && <BadgeLocation code={alloc.fournisseur_code} />}
    </>
  );
}
