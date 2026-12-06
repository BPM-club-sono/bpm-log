import type { StatutAllocation, StatutEquipment } from "@/lib/types";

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
