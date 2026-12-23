import { normaliser } from "@/lib/barcode";
import { correspond } from "@/lib/recherche";
import type { Allocation } from "@/lib/types";
import { indexDescendants } from "./arbrePresta";

export interface OptionFiltre {
  valeur: string;
  libelle: string;
}

export interface FournisseurChip {
  id: number;
  nom: string;
}

/**
 * Prestataires de location distincts présents dans les allocations, triés par
 * nom. Le `fournisseur_nom` peut manquer sur un vieux snapshot offline →
 * libellé de repli « Location ».
 */
export function fournisseurChips(allocations: Allocation[]): FournisseurChip[] {
  const byId = new Map<number, string>();
  for (const a of allocations) {
    if (!a.equipment_externe || a.fournisseur_id == null) continue;
    if (!byId.has(a.fournisseur_id)) {
      byId.set(a.fournisseur_id, a.fournisseur_nom ?? "Location");
    }
  }
  return [...byId.entries()]
    .map(([id, nom]) => ({ id, nom }))
    .sort((a, b) => a.nom.localeCompare(b.nom));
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
 * Filtre par loueur, par texte, puis par le menu. Garde les contenants ancêtres des
 * résultats ; un flight qui correspond garde tout son contenu ; les flights
 * qui contiennent un résultat sont à ouvrir de force, pour qu'on le voie.
 */
export function filtrerPresta(
  allocs: Allocation[],
  {
    filtre,
    q,
    categorieDe,
    aussi,
    garde,
  }: {
    filtre: string;
    q: string;
    /** Chemin de la catégorie, cherché comme les noms. */
    categorieDe?: (a: Allocation) => string | null | undefined;
    /** Garde aussi ces lignes, trouvées autrement que par leur texte. */
    aussi?: (a: Allocation) => boolean;
    /** Filtres du menu : seules ces lignes restent, avec les flights qui les portent. */
    garde?: (a: Allocation) => boolean;
  },
): {
  visibles: Allocation[];
  ouvertsForces: Set<number>;
  /** Sans les flights gardés seulement parce qu'ils portent un résultat. */
  trouves: Allocation[];
} {
  const base = allocs.filter((a) => passeChip(a, filtre));
  if (!q.trim() && !garde) return { visibles: base, ouvertsForces: new Set(), trouves: base };

  const parEquip = new Map<number, Allocation>();
  for (const a of base) parEquip.set(a.equipment_id, a);
  const descendantsOf = indexDescendants(base);

  const correspondA = (a: Allocation) =>
    aussi?.(a) ||
    correspond(
      q,
      a.equipment_nom,
      a.equipment_nom_court,
      a.equipment_modele_nom,
      a.equipment_modele_nom_court,
      a.equipment_modele_marque,
      a.equipment_barcode,
      a.fournisseur_nom,
      categorieDe?.(a),
    );
  const directs = q.trim() ? base.filter(correspondA) : base;
  const parTexte = new Set(q.trim() ? directs.flatMap((a) => [a, ...descendantsOf(a)]) : base);
  const trouves = base.filter((a) => parTexte.has(a) && (!garde || garde(a)));

  // Un flight s'ouvre sur ce qu'on a cherché ou filtré, pas sur le reste de son contenu.
  const ouvrent = garde ? trouves : directs;
  const gardes = new Set(trouves.map((a) => a.id));
  const ouverts = new Set<number>();
  for (const a of ouvrent) {
    // Chaîne d'ancêtres (garde-fou contre les cycles).
    const vus = new Set<number>([a.equipment_id]);
    let cid = a.equipment_contenant_id;
    while (cid != null && !vus.has(cid)) {
      vus.add(cid);
      const parent = parEquip.get(cid);
      if (!parent) break;
      gardes.add(parent.id);
      ouverts.add(parent.id);
      cid = parent.equipment_contenant_id;
    }
  }
  return { visibles: base.filter((a) => gardes.has(a.id)), ouvertsForces: ouverts, trouves };
}

/** Allocation dont le code-barres égale la saisie (normalisés), sinon null. */
export function codeExact(allocs: Allocation[], saisie: string): Allocation | null {
  const code = normaliser(saisie);
  if (!code) return null;
  return allocs.find((a) => normaliser(a.equipment_barcode ?? "") === code) ?? null;
}
