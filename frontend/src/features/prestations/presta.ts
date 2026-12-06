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
