import { dansCategorie } from "@/features/materiel/categories";
import { chezFournisseur } from "@/features/materiel/filtreFournisseur";
import type { Choix, FiltresMateriel } from "@/features/materiel/filtres";
import { cheminDe } from "@/lib/categories";
import { correspond } from "@/lib/recherche";
import type { Categorie, EquipmentListItem } from "@/lib/types";

/** Filtres du Parc : ce qu'est le matériel (sa catégorie), dans quel état il est, et à qui il
 *  est. Les états se cumulent. */
export type FiltreEtat = "panne" | "stock-bas" | "incomplet" | "archives";

export type Filtres = FiltresMateriel<FiltreEtat>;

export const ETATS: Choix<FiltreEtat>[] = [
  { value: "panne", label: "En panne" },
  { value: "stock-bas", label: "Stock bas" },
  { value: "incomplet", label: "Il en manque" },
  { value: "archives", label: "Archives", ailleurs: true },
];

function dansEtat(e: EquipmentListItem, etat: FiltreEtat): boolean {
  switch (etat) {
    case "panne":
      return e.statut_actuel === "En_Panne" || e.statut_actuel === "En_Reparation";
    case "stock-bas":
      return !!e.quantite?.stock_bas;
    case "incomplet":
      return (e.quantite?.ecart ?? 0) < 0;
    // Les archives sont une autre liste de l'API, déjà filtrée.
    case "archives":
      return true;
  }
}

export function filtrerParc(
  items: EquipmentListItem[],
  cats: Categorie[],
  f: Filtres,
  q: string,
): EquipmentListItem[] {
  const categorie = dansCategorie(cats, f.categorie);
  // Chercher « prolyte » ou « structure » trouve aussi par catégorie.
  const chemins = new Map(cats.map((c) => [c.id, cheminDe(cats, c.id)]));
  return items.filter((e) => {
    if (!categorie(e.categorie_id)) return false;
    if (!chezFournisseur(e, f.fournisseur)) return false;
    if (!f.etats.every((etat) => dansEtat(e, etat))) return false;
    const chemin = e.categorie_id !== null ? chemins.get(e.categorie_id) : null;
    return correspond(
      q,
      e.nom,
      e.nom_court,
      e.barcode_uid,
      e.modele_nom,
      chemin ?? e.categorie_nom,
    );
  });
}
