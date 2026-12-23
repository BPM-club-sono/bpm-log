import { BadgeHs, BadgeLocation } from "@/features/materiel/Badges";
import { STATUT_BLOQUANT } from "@/features/materiel/statuts";
import type { Allocation } from "@/lib/types";
import { estHs } from "./presta";

/** Badges d'une allocation : HS/Perdu/Réformé si l'unité est tombée, loueur si louée. */
export function BadgesAlloc({ alloc }: { alloc: Allocation }) {
  return (
    <>
      {estHs(alloc) && <BadgeHs label={STATUT_BLOQUANT[alloc.equipment_statut!]!} />}
      {alloc.equipment_externe && <BadgeLocation code={alloc.fournisseur_code} />}
    </>
  );
}
