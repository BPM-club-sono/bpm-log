import { ancetres, descendantsIds, enfants } from "@/lib/categories";
import type { Categorie, EquipmentListItem } from "@/lib/types";

/** La catégorie dans toutes les listes de matériel : filtrer, proposer, ranger. */
export type FiltreCategorie = "toutes" | "aucune" | number;

export function lireCategorie(v: string | null): FiltreCategorie {
  if (v === "aucune") return "aucune";
  const n = Number(v);
  return v && Number.isInteger(n) ? n : "toutes";
}

/** Une catégorie couvre ses sous-catégories, à toute profondeur. */
export function dansCategorie(cats: Categorie[], choisie: FiltreCategorie) {
  if (choisie === "toutes") return () => true;
  if (choisie === "aucune") return (id: number | null) => id === null;
  const ids = descendantsIds(cats, choisie);
  return (id: number | null) => id !== null && ids.has(id);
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

export interface Groupe<T> {
  cle: string;
  /** Null quand il n'y a qu'un groupe : un titre n'apprendrait rien. */
  nom: string | null;
  items: T[];
}

/** Range par catégorie racine, dans l'ordre alphabétique, « Sans catégorie » à la fin. */
export function grouper<T>(
  items: T[],
  cats: Categorie[],
  categorieDe: (item: T) => number | null,
): Groupe<T>[] {
  const groupes = new Map<string, Groupe<T>>();
  for (const item of items) {
    const id = categorieDe(item);
    const racine = id === null ? undefined : ancetres(cats, id)[0];
    const cle = racine ? String(racine.id) : "aucune";
    const g = groupes.get(cle) ?? { cle, nom: racine?.nom ?? "Sans catégorie", items: [] };
    g.items.push(item);
    groupes.set(cle, g);
  }
  const tries = [...groupes.values()].sort(
    (a, b) =>
      Number(a.cle === "aucune") - Number(b.cle === "aucune") || a.nom!.localeCompare(b.nom!, "fr"),
  );
  return tries.length === 1 ? [{ ...tries[0], nom: null }] : tries;
}
