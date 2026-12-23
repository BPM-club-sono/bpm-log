import { ancetres, cheminDe } from "@/lib/categories";
import { correspond } from "@/lib/recherche";
import type { Allocation, Categorie, EquipmentListItem, ModeleDispo } from "@/lib/types";
import { allocsDe, type Noeud } from "./arbrePresta";
import { cleModele } from "@/features/materiel/piles";

/** Clé (modèle, loueur) d'une unité allouée ; null pour une fiche sans modèle. */
export const cleUnite = (a: Allocation) =>
  a.equipment_modele_id == null
    ? null
    : cleModele({
        modele_id: a.equipment_modele_id,
        fournisseur_id: a.equipment_externe ? (a.fournisseur_id ?? null) : null,
      });

/**
 * Coupe une recherche en deux : ce qui est dans la prestation, et ce que le parc peut
 * ajouter. `ancre` : les fiches présentes quand le texte a été tapé. Ce qu'on ajoute
 * ensuite reste compté sur la ligne du parc, sous le doigt, au lieu de sauter plus haut.
 */
export function partager(
  allocs: Allocation[],
  ancre: ReadonlySet<number>,
): { prevus: Allocation[]; clesPrevues: Set<string> } {
  const ids = new Set(allocs.map((a) => a.equipment_id));
  const aLaRacine = (a: Allocation) =>
    a.equipment_contenant_id == null || !ids.has(a.equipment_contenant_id);
  // Une unité rangée dans un flight ne se dose pas seule : le parc propose encore son modèle.
  const clesPrevues = new Set<string>();
  for (const a of allocs) {
    const cle = cleUnite(a);
    if (cle && a.quantite === 1 && ancre.has(a.equipment_id) && aLaRacine(a)) clesPrevues.add(cle);
  }
  const prevus = allocs.filter((a) => {
    if (ancre.has(a.equipment_id)) return true;
    const cle = cleUnite(a);
    return cle !== null && clesPrevues.has(cle) && aLaRacine(a);
  });
  return { prevus, clesPrevues };
}

export type LigneParc =
  | { kind: "modele"; cle: string; nom: string; categorieId: number | null; modele: ModeleDispo }
  | { kind: "objet"; cle: string; nom: string; categorieId: number | null; objet: EquipmentListItem };

/** Ce qu'on peut ajouter : un modèle par loueur (le serveur choisit l'unité), plus les
 *  flights et les fiches sans modèle. */
export function lignesParc(modeles: ModeleDispo[], fiches: EquipmentListItem[]): LigneParc[] {
  const lignes: LigneParc[] = [
    ...modeles.map((m) => ({
      kind: "modele" as const,
      cle: cleModele(m),
      nom: m.nom_court ?? m.nom,
      categorieId: m.categorie_id,
      modele: m,
    })),
    ...fiches
      .filter((e) => !!e.est_contenant || !e.modele_id)
      .map((e) => ({
        kind: "objet" as const,
        cle: `objet-${e.id}`,
        nom: e.nom_court ?? e.nom,
        categorieId: e.categorie_id,
        objet: e,
      })),
  ];
  return lignes.sort((a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true }));
}

/** Même recherche que le Parc : nom, nom court, marque, loueur, catégorie, code-barres. Un
 *  modèle se trouve aussi par le nom ou le code d'une de ses unités. */
export function chercherParc(
  lignes: LigneParc[],
  fiches: EquipmentListItem[],
  cats: Categorie[],
  q: string,
): LigneParc[] {
  if (!q.trim()) return lignes;
  const parUnite = new Set<number>();
  for (const e of fiches) {
    if (e.modele_id && correspond(q, e.nom, e.nom_court, e.barcode_uid)) parUnite.add(e.modele_id);
  }
  const chemins = new Map(cats.map((c) => [c.id, cheminDe(cats, c.id)]));
  return lignes.filter((l) => {
    const chemin = l.categorieId === null ? null : chemins.get(l.categorieId);
    if (l.kind === "objet") {
      return correspond(q, l.objet.nom, l.objet.nom_court, l.objet.barcode_uid, chemin);
    }
    const m = l.modele;
    return (
      parUnite.has(m.modele_id) ||
      correspond(q, m.nom, m.nom_court, m.marque, m.fournisseur_nom, chemin)
    );
  });
}

/** Où ranger un flight sans catégorie : là où est le gros de son contenu. */
export function categorieNoeud(n: Noeud, cats: Categorie[]): number | null {
  if (n.kind !== "flight") return allocsDe(n)[0].equipment_categorie_id ?? null;
  if (n.alloc.equipment_categorie_id != null) return n.alloc.equipment_categorie_id;
  const parRacine = new Map<number, number>();
  for (const a of n.enfants.flatMap(allocsDe)) {
    const racine = a.equipment_categorie_id && ancetres(cats, a.equipment_categorie_id)[0]?.id;
    if (racine) parRacine.set(racine, (parRacine.get(racine) ?? 0) + a.quantite);
  }
  return [...parRacine].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
