import type { StatutEquipment } from "@/lib/types";

/** Statuts qui interdisent l'allocation (miroir de services/disponibilite.py). */
export const STATUT_BLOQUANT: Partial<Record<StatutEquipment, string>> = {
  En_Panne: "HS",
  En_Reparation: "HS",
  Perdu: "Perdu",
  Reforme: "Réformé",
};
