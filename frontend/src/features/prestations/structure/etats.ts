import type { GenreObjetPlan, LignePlan } from "@/lib/types";
import { cleLigne } from "../planMvr";

export type EtatPiece = "bpm" | "fournisseur" | "choisir" | "indicatif" | "decor";

/** Une couleur de theme.css par état ; la sélection, elle, se marque d'un repère. */
export const ETATS: Record<EtatPiece, { label: string; variable: string }> = {
  bpm: { label: "Chez BPM", variable: "--success" },
  fournisseur: { label: "Chez un fournisseur", variable: "--accent" },
  choisir: { label: "À choisir", variable: "--warning" },
  indicatif: { label: "Indicatif ou ignoré", variable: "--fg-subtle" },
  decor: { label: "Décor", variable: "--line-strong" },
};

/** Un objet du plan, tel que l'API le décrit dans la scène. */
export interface ObjetScene {
  uuid: string;
  genre: GenreObjetPlan;
  nom: string;
  /** Unités de matériel : 1, ou les dalles d'un écran (0 : illisible). */
  quantite: number;
  /** Aucun modèle 3D lisible : une boîte en tient lieu. */
  boite: boolean;
}

const parts = (l: LignePlan) => {
  const retenue = l.reference !== null && !l.reference.retiree;
  return {
    bpm: l.bpm,
    fournisseur: l.loue + (retenue ? l.a_louer : 0),
    choisir: retenue ? 0 : l.a_louer,
  };
};

/** Un type servi par plusieurs sources : ses pièces sont pareilles, n'importe laquelle peut
 *  venir de n'importe où. */
export function estPartagee(l: LignePlan): boolean {
  if (l.genre === "son" || l.ignore) return false;
  return Object.values(parts(l)).filter((n) => n > 0).length > 1;
}

/** L'état de chaque objet, dans l'ordre reçu. La répartition d'un type est un nombre : on la
 *  distribue sur ses pièces, BPM d'abord, pour que les couleurs disent les bons totaux. */
export function etatsPieces(lignes: LignePlan[], objets: ObjetScene[]): EtatPiece[] {
  const parCle = new Map(lignes.map((l) => [cleLigne(l), l]));
  const comptes = new Map<string, number>();
  return objets.map((o) => {
    const cle = cleLigne(o);
    const l = parCle.get(cle);
    if (!l) return "decor";
    if (l.genre === "son" || l.ignore) return "indicatif";
    if (o.quantite === 0) return "choisir";
    const fin = (comptes.get(cle) ?? 0) + o.quantite;
    comptes.set(cle, fin);
    const p = parts(l);
    // Un écran à cheval sur deux sources prend l'état qui demande le plus d'attention.
    if (fin <= p.bpm) return "bpm";
    return fin <= p.bpm + p.fournisseur ? "fournisseur" : "choisir";
  });
}
