import type { FiltreCategorie } from "./categories";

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
  /** L'option ouvre une autre liste, pas encore chargée : on ne sait pas la compter. */
  ailleurs?: boolean;
}
