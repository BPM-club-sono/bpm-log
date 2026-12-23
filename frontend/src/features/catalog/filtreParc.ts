import { ancetres, cheminDe, descendantsIds, enfants } from "@/lib/categories";
import { correspond } from "@/lib/recherche";
import type { Categorie, EquipmentListItem } from "@/lib/types";
import { chezFournisseur } from "./filtreFournisseur";

/** Filtres du Parc : ce qu'est le matériel (sa catégorie), dans quel état il est, et à qui il
 *  est. Les états se cumulent. */
export type FiltreCategorie = "toutes" | "aucune" | number;
export type FiltreEtat = "panne" | "stock-bas" | "incomplet" | "archives";

export interface Filtres {
  categorie: FiltreCategorie;
  etats: FiltreEtat[];
  /** Voir filtreFournisseur. */
  fournisseur: string;
  q: string;
}

export const ETATS: { value: FiltreEtat; label: string }[] = [
  { value: "panne", label: "En panne" },
  { value: "stock-bas", label: "Stock bas" },
  { value: "incomplet", label: "Il en manque" },
  { value: "archives", label: "Archives" },
];

export function lireCategorie(v: string | null): FiltreCategorie {
  if (v === "aucune") return "aucune";
  const n = Number(v);
  return v && Number.isInteger(n) ? n : "toutes";
}

/** `?etat=panne,stock-bas` ; ce qui est inconnu est ignoré. */
export function lireEtats(v: string | null): FiltreEtat[] {
  const demandes = (v ?? "").split(",");
  return ETATS.filter((e) => demandes.includes(e.value)).map((e) => e.value);
}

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
): EquipmentListItem[] {
  // Une catégorie couvre aussi ses sous-catégories, à toute profondeur.
  const ids = typeof f.categorie === "number" ? descendantsIds(cats, f.categorie) : null;
  // Chercher « prolyte » ou « structure » trouve aussi par catégorie.
  const chemins = new Map(cats.map((c) => [c.id, cheminDe(cats, c.id)]));
  return items.filter((e) => {
    if (f.categorie === "aucune" && e.categorie_id !== null) return false;
    if (ids && (e.categorie_id === null || !ids.has(e.categorie_id))) return false;
    if (!chezFournisseur(e, f.fournisseur)) return false;
    if (!f.etats.every((etat) => dansEtat(e, etat))) return false;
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

/** `poids` : pour combien l'élément compte (un lot de 12 câbles : 12). */
export type Rangeable = Pick<EquipmentListItem, "categorie_id"> & { poids?: number };

export interface NiveauCategories {
  /** null = les catégories de premier rang. */
  parent: Categorie | null;
  /** Celle qui est ouverte à ce niveau, elle ou une de ses sous-catégories étant choisie. */
  ouverte: number | null;
  choix: { categorie: Categorie; nb: number }[];
}

/** Les niveaux à montrer dans le menu : les racines, puis, sous chaque catégorie ouverte, ce
 *  qui l'affine. Seules celles qui contiennent du matériel apparaissent, la plus fournie
 *  d'abord. `items` décide de l'ordre et de la présence, qui ne bougent donc pas sous le
 *  doigt ; `restants` (après les autres filtres) donne les nombres. */
export function niveauxCategories(
  cats: Categorie[],
  items: Rangeable[],
  restants: Rangeable[],
  choisie: FiltreCategorie,
): NiveauCategories[] {
  const compter = (liste: Rangeable[]) => {
    const nb = new Map<number, number>();
    for (const e of liste) {
      if (e.categorie_id === null) continue;
      for (const a of ancetres(cats, e.categorie_id)) {
        nb.set(a.id, (nb.get(a.id) ?? 0) + (e.poids ?? 1));
      }
    }
    return nb;
  };
  const presents = compter(items);
  const nombres = compter(restants);
  const lignee = typeof choisie === "number" ? ancetres(cats, choisie) : [];

  return [null, ...lignee]
    .map((parent, i) => ({
      parent,
      ouverte: lignee[i]?.id ?? null,
      choix: enfants(cats, parent?.id ?? null)
        .filter((c) => presents.has(c.id) || c.id === lignee[i]?.id)
        .sort((a, b) => (presents.get(b.id) ?? 0) - (presents.get(a.id) ?? 0))
        .map((categorie) => ({ categorie, nb: nombres.get(categorie.id) ?? 0 })),
    }))
    .filter((n) => n.choix.length > 0);
}
