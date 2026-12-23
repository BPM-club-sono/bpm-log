import { ancetres, cheminDe, descendantsIds, enfants } from "@/lib/categories";
import { correspond } from "@/lib/recherche";
import type { Categorie, EquipmentListItem } from "@/lib/types";

/** Filtres du Parc : d'abord ce qu'est le matériel (sa catégorie), puis, à part,
 *  les états qu'on cherche plus rarement. La façon de compter (unité, vrac,
 *  consommable) n'est pas un filtre : personne ne cherche « du standard ». */
export type FiltreCategorie = "toutes" | "aucune" | number;
export type FiltreEtat = "panne" | "loue" | "stock-bas" | "archives";

export const ETATS: { value: FiltreEtat; label: string }[] = [
  { value: "panne", label: "En panne" },
  { value: "loue", label: "Loué" },
  { value: "stock-bas", label: "Stock bas" },
  { value: "archives", label: "Archives" },
];

export function lireCategorie(v: string | null): FiltreCategorie {
  if (v === "aucune") return "aucune";
  const n = Number(v);
  return v && Number.isInteger(n) ? n : "toutes";
}

export function lireEtat(v: string | null): FiltreEtat | null {
  return ETATS.find((e) => e.value === v)?.value ?? null;
}

function dansEtat(e: EquipmentListItem, etat: FiltreEtat | null): boolean {
  switch (etat) {
    case "panne":
      return e.statut_actuel === "En_Panne" || e.statut_actuel === "En_Reparation";
    case "loue":
      return e.externe;
    case "stock-bas":
      return !!e.conso?.en_alerte;
    // Les archives sont une autre liste de l'API, déjà filtrée.
    default:
      return true;
  }
}

export function filtrerParc(
  items: EquipmentListItem[],
  cats: Categorie[],
  f: { categorie: FiltreCategorie; etat: FiltreEtat | null; q: string },
): EquipmentListItem[] {
  // Une catégorie couvre aussi ses sous-catégories, à toute profondeur.
  const ids = typeof f.categorie === "number" ? descendantsIds(cats, f.categorie) : null;
  // Chercher « prolyte » ou « structure » trouve aussi par catégorie.
  const chemins = new Map(cats.map((c) => [c.id, cheminDe(cats, c.id)]));
  return items.filter((e) => {
    if (f.categorie === "aucune" && e.categorie_id !== null) return false;
    if (ids && (e.categorie_id === null || !ids.has(e.categorie_id))) return false;
    if (!dansEtat(e, f.etat)) return false;
    const chemin = e.categorie_id !== null ? chemins.get(e.categorie_id) : null;
    return correspond(
      f.q,
      e.nom,
      e.nom_court,
      e.barcode_uid,
      e.modele_nom,
      chemin ?? e.categorie_nom,
    );
  });
}

/** Puces à montrer. Sans choix : toutes les racines. Avec un choix : lui et ses
 *  ancêtres (`lignee`, à retirer pour remonter), puis ce qui l'affine (ses
 *  enfants, ou ses voisines quand il n'en a pas). Seules les catégories qui
 *  contiennent du matériel apparaissent, la plus fournie d'abord. */
export function pucesCategories(
  cats: Categorie[],
  items: Pick<EquipmentListItem, "categorie_id">[],
  choisie: FiltreCategorie,
): { lignee: Categorie[]; choix: Categorie[] } {
  const nb = new Map<number, number>();
  for (const e of items) {
    if (e.categorie_id === null) continue;
    for (const a of ancetres(cats, e.categorie_id)) nb.set(a.id, (nb.get(a.id) ?? 0) + 1);
  }
  const fournies = (parentId: number | null) =>
    enfants(cats, parentId)
      .filter((c) => nb.has(c.id))
      .sort((a, b) => (nb.get(b.id) ?? 0) - (nb.get(a.id) ?? 0));

  const lignee = typeof choisie === "number" ? ancetres(cats, choisie) : [];
  const derniere = lignee.at(-1);
  if (!derniere) return { lignee, choix: fournies(null) };
  const dessous = fournies(derniere.id);
  if (dessous.length > 0 || derniere.parent_id === null) return { lignee, choix: dessous };
  return { lignee, choix: fournies(derniere.parent_id).filter((c) => c.id !== derniere.id) };
}
