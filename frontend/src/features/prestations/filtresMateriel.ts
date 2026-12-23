import { chezFournisseur, type Fourni } from "@/features/catalog/filtreFournisseur";
import type { FiltreCategorie } from "@/features/catalog/filtreParc";
import type { Allocation, Categorie } from "@/lib/types";
import type { Noeud } from "./arbrePresta";
import { estHs, STATUT_BLOQUANT } from "./presta";
import { categorieNoeud, cleUnite, dansCategorie, type LigneParc } from "./rechercheMateriel";

/** Les choix du menu. Les états se cumulent ; un seul fournisseur à la fois. */
export interface FiltresMateriel<E extends string = string> {
  categorie: FiltreCategorie;
  etats: E[];
  /** Voir filtreFournisseur. */
  fournisseur: string;
}

export interface Choix<E extends string = string> {
  value: E;
  label: string;
}

// --- Dans la prestation -------------------------------------------------------

export type EtatPresta = "hs" | "a-sortir" | "dehors";
export const ETATS_PRESTA: Choix<EtatPresta>[] = [
  { value: "hs", label: "HS" },
  { value: "a-sortir", label: "Pas encore sorti" },
  { value: "dehors", label: "Dehors" },
];

export function dansEtatPresta(a: Allocation, etat: EtatPresta): boolean {
  switch (etat) {
    case "hs":
      return estHs(a);
    case "a-sortir":
      return a.quantite_sortie < a.quantite;
    case "dehors":
      return a.quantite_sortie > a.quantite_retournee;
  }
}

/** À qui est la ligne : rien = BPM. */
export const fourniPar = (a: Allocation): Fourni => (a.equipment_externe ? a : {});

/** Catégorie de chaque ligne ; un flight sans catégorie prend celle du gros de son contenu,
 *  comme dans la liste. */
export function categoriesDe(
  noeuds: Noeud[],
  cats: Categorie[],
): (a: Allocation) => number | null {
  const flights = new Map<number, number | null>();
  const visiter = (liste: Noeud[]) => {
    for (const n of liste) {
      if (n.kind !== "flight") continue;
      flights.set(n.alloc.equipment_id, categorieNoeud(n, cats));
      visiter(n.enfants);
    }
  };
  visiter(noeuds);
  return (a) => flights.get(a.equipment_id) ?? a.equipment_categorie_id ?? null;
}

export function gardePresta(
  f: FiltresMateriel<EtatPresta>,
  cats: Categorie[],
  categorieDe: (a: Allocation) => number | null,
) {
  const categorie = dansCategorie(cats, f.categorie);
  return (a: Allocation) =>
    categorie(categorieDe(a)) &&
    f.etats.every((e) => dansEtatPresta(a, e)) &&
    chezFournisseur(fourniPar(a), f.fournisseur);
}

// --- Dans le parc, depuis une prestation --------------------------------------

export type EtatParc = "dispo" | "absent" | "present";
export const ETATS_PARC: Choix<EtatParc>[] = [
  { value: "dispo", label: "Disponible" },
  { value: "absent", label: "Pas encore prévu" },
  { value: "present", label: "Déjà prévu" },
];

export const fourniLigne = (l: LigneParc): Fourni => (l.kind === "modele" ? l.modele : l.objet);

/** L'état de chaque ligne à un instant donné. */
export type Photo = Map<string, Set<EtatParc>>;

export function photographier(lignes: LigneParc[], allocs: Allocation[]): Photo {
  const fiches = new Set(allocs.map((a) => a.equipment_id));
  const modeles = new Set(allocs.map(cleUnite));
  return new Map(
    lignes.map((l) => {
      const present = l.kind === "modele" ? modeles.has(l.cle) : fiches.has(l.objet.id);
      const dispo =
        l.kind === "modele"
          ? l.modele.dispo > 0
          : !STATUT_BLOQUANT[l.objet.statut_actuel] &&
            !l.objet.occupe_par &&
            (!present || l.objet.quantite !== null);
      return [l.cle, new Set<EtatParc>([present ? "present" : "absent", ...(dispo ? ["dispo" as const] : [])])];
    }),
  );
}

export function filtrerLignes(
  lignes: LigneParc[],
  f: FiltresMateriel<EtatParc>,
  cats: Categorie[],
  photo: Photo,
): LigneParc[] {
  const categorie = dansCategorie(cats, f.categorie);
  return lignes.filter(
    (l) =>
      categorie(l.categorieId) &&
      f.etats.every((e) => photo.get(l.cle)?.has(e)) &&
      chezFournisseur(fourniLigne(l), f.fournisseur),
  );
}
