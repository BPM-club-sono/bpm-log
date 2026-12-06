import type { ModeleDispo } from "@/lib/types";

/** « 10 dans la presta · 0 dispo en plus » ; rien d'alloué : « 6 dispo sur 8 ». */
export function libelleDispo(r: Pick<ModeleDispo, "alloues" | "dispo" | "total">): string {
  if (r.alloues === 0) return `${r.dispo} dispo sur ${r.total}`;
  return `${r.alloues} dans la presta · ${r.dispo} dispo en plus`;
}

export function titreMoins(r: Pick<ModeleDispo, "retirables">): string {
  return r.retirables > 0 ? "Retirer une unité de la prestation" : "Rien à retirer";
}

export function titrePlus(r: Pick<ModeleDispo, "dispo">): string {
  return r.dispo === 0
    ? "Plus d'unité disponible (déjà prises, hors service ou sur une autre prestation)"
    : "Ajouter une unité à la prestation";
}

/** Clé d'une ligne : un modèle par loueur (null = matériel BPM). */
export const cleModele = (r: { modele_id: number; fournisseur_id: number | null }) =>
  `${r.modele_id}:${r.fournisseur_id ?? "bpm"}`;
