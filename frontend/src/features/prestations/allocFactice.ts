import type { Allocation } from "@/lib/types";

/** Fabrique d'allocation pour les tests (unitaire, non pointée, sans modèle). */
export function alloc(id: number, equipment_id: number, opts: Partial<Allocation> = {}): Allocation {
  return {
    id,
    presta_id: 1,
    equipment_id,
    quantite: 1,
    quantite_sortie: 0,
    quantite_retournee: 0,
    statut: "Planifie",
    equipment_nom: `eq-${equipment_id}`,
    equipment_barcode: `BC-${equipment_id}`,
    ...opts,
  };
}
