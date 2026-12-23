import type { ModeleDispo } from "@/lib/types";

/** « 3 dispo en plus » ; rien d'alloué : « 6 dispo sur 8 ». Le nombre déjà alloué se lit
 *  entre le − et le +. */
export function libelleDispo(r: Pick<ModeleDispo, "alloues" | "dispo" | "total">): string {
  if (r.alloues === 0) return `${r.dispo} dispo sur ${r.total}`;
  return `${r.dispo} dispo en plus`;
}

/** Clé d'une ligne : un modèle par loueur (null = matériel BPM). */
export const cleModele = (r: { modele_id: number; fournisseur_id: number | null }) =>
  `${r.modele_id}:${r.fournisseur_id ?? "bpm"}`;
