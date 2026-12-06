import type { Allocation, StatutAllocation, StatutEquipment } from "@/lib/types";

export const STATUT_ALLOC_LABEL: Record<StatutAllocation, string> = {
  Planifie: "Planifié",
  Sorti: "Sorti",
  Retourne: "Retourné",
};

/** Statuts qui interdisent l'allocation (miroir de services/disponibilite.py). */
export const STATUT_BLOQUANT: Partial<Record<StatutEquipment, string>> = {
  En_Panne: "HS",
  En_Reparation: "HS",
  Perdu: "Perdu",
  Reforme: "Réformé",
};

export function clamp(v: number, low: number, high: number): number {
  return Math.max(low, Math.min(v, high));
}

/** Unité tombée en panne (ou perdue) depuis son allocation : à remplacer à la main. */
export function estHs(a: Allocation): boolean {
  return a.statut !== "Retourne" && !!a.equipment_statut && !!STATUT_BLOQUANT[a.equipment_statut];
}

/** Libellé d'une allocation : nom, à défaut code-barres, à défaut identifiant. */
export const nomAlloc = (a: Allocation) =>
  a.equipment_nom ?? a.equipment_barcode ?? `#${a.equipment_id}`;

/** Libellé d'une allocation dans les listes : nom court s'il existe, sinon `nomAlloc`. */
export const nomAllocAffiche = (a: Allocation) => a.equipment_nom_court ?? nomAlloc(a);

export type ChecklistSens = "sortie" | "retour";

/** Valeur courante d'une ligne selon le sens (sortie ou retour). */
export function current(alloc: Allocation, sens: ChecklistSens): number {
  return sens === "sortie" ? alloc.quantite_sortie : alloc.quantite_retournee;
}

/** Objectif d'une ligne : la quantité prévue en sortie, la quantité sortie en retour. */
export function target(alloc: Allocation, sens: ChecklistSens): number {
  return sens === "sortie" ? alloc.quantite : alloc.quantite_sortie;
}
