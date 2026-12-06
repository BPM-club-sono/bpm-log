import { normaliser } from "@/lib/barcode";
import { correspond } from "@/lib/recherche";
import type { Allocation } from "@/lib/types";
import { buildAllocTree, fournisseurChips } from "./prestationTree";

export interface OptionFiltre {
  valeur: string;
  libelle: string;
}

/**
 * Options du filtre par loueur : « Tous », « Matériel BPM » (si présent), puis
 * un loueur par fournisseur. À l'écran de décider s'il y a assez de groupes.
 */
export function optionsFiltre(allocs: Allocation[]): OptionFiltre[] {
  const options: OptionFiltre[] = [{ valeur: "tous", libelle: "Tous" }];
  if (allocs.some((a) => !a.equipment_externe)) {
    options.push({ valeur: "interne", libelle: "Matériel BPM" });
  }
  for (const f of fournisseurChips(allocs)) {
    options.push({ valeur: String(f.id), libelle: f.nom });
  }
  return options;
}

function passeChip(a: Allocation, filtre: string): boolean {
  if (filtre === "tous") return true;
  if (filtre === "interne") return !a.equipment_externe;
  return !!a.equipment_externe && String(a.fournisseur_id) === filtre;
}

/**
 * Filtre par loueur puis par texte. Garde les contenants ancêtres des
 * résultats ; un flight qui correspond garde tout son contenu ; les flights
 * qui ne contiennent que des résultats sont à ouvrir de force.
 */
export function filtrerPresta(
  allocs: Allocation[],
  { filtre, q }: { filtre: string; q: string },
): { visibles: Allocation[]; ouvertsForces: Set<number> } {
  const base = allocs.filter((a) => passeChip(a, filtre));
  if (!q.trim()) return { visibles: base, ouvertsForces: new Set() };

  const parEquip = new Map<number, Allocation>();
  for (const a of base) parEquip.set(a.equipment_id, a);
  const { descendantsOf } = buildAllocTree(base);

  const garde = new Set<number>();
  const ouverts = new Set<number>();
  const correspondA = (a: Allocation) =>
    correspond(
      q,
      a.equipment_nom,
      a.equipment_modele_nom,
      a.equipment_modele_marque,
      a.equipment_barcode,
      a.fournisseur_nom,
    );
  const ids = new Map<Allocation, boolean>();
  for (const a of base) ids.set(a, correspondA(a));

  for (const a of base) {
    if (!ids.get(a)) continue;
    garde.add(a.id);
    for (const d of descendantsOf(a)) garde.add(d.id);
    // Chaîne d'ancêtres (garde-fou contre les cycles).
    const vus = new Set<number>([a.equipment_id]);
    let cid = a.equipment_contenant_id;
    while (cid != null && !vus.has(cid)) {
      vus.add(cid);
      const parent = parEquip.get(cid);
      if (!parent) break;
      garde.add(parent.id);
      if (!ids.get(parent)) ouverts.add(parent.id);
      cid = parent.equipment_contenant_id;
    }
  }
  return { visibles: base.filter((a) => garde.has(a.id)), ouvertsForces: ouverts };
}

/** Allocation dont le code-barres égale la saisie (normalisés), sinon null. */
export function codeExact(allocs: Allocation[], saisie: string): Allocation | null {
  const code = normaliser(saisie);
  if (!code) return null;
  return allocs.find((a) => normaliser(a.equipment_barcode ?? "") === code) ?? null;
}
