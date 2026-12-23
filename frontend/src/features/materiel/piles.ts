import type { EquipmentListItem } from "@/lib/types";

/** Clé d'une pile : un modèle par loueur (null = matériel BPM). */
export const cleModele = (r: { modele_id: number; fournisseur_id: number | null }) =>
  `${r.modele_id}:${r.fournisseur_id ?? "bpm"}`;

export interface Pile<T> {
  /** Null pour ce qui ne s'empile pas : flight, matériel compté, fiche sans modèle. */
  cle: string | null;
  items: T[];
}

/** La règle de regroupement de toutes les listes : même clé, même pile, à la place de sa
 *  première unité. */
export function empiler<T>(items: T[], cleDe: (item: T) => string | null): Pile<T>[] {
  const piles: Pile<T>[] = [];
  const parCle = new Map<string, Pile<T>>();
  for (const item of items) {
    const cle = cleDe(item);
    const pile = cle === null ? undefined : parCle.get(cle);
    if (pile) {
      pile.items.push(item);
      continue;
    }
    const neuve = { cle, items: [item] };
    piles.push(neuve);
    if (cle !== null) parCle.set(cle, neuve);
  }
  return piles;
}

/** Où elle est rangée : dans un flight, sinon dans un lieu. */
export const lieuDe = (e: EquipmentListItem) =>
  e.contenant_nom ?? e.emplacement_nom ?? null;
