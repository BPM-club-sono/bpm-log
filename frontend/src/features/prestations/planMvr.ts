import type { EcartPlan, GenreObjetPlan, LignePlan } from "@/lib/types";
import type { Ton } from "@/shared/Badge";

const TITRES: Record<GenreObjetPlan, string> = {
  pont: "Ponts",
  projecteur: "Projecteurs",
  ecran: "Écrans",
  praticable: "Praticables",
  autre: "Autres objets",
  son: "Son",
  decor: "Décor",
};

const s = (n: number) => (n > 1 ? "s" : "");

/** Une section par genre, dans l'ordre reçu de l'API. */
export function grouperPlan(
  lignes: LignePlan[],
): { genre: GenreObjetPlan; titre: string; lignes: LignePlan[] }[] {
  const genres = [...new Set(lignes.map((l) => l.genre))];
  return genres.map((genre) => ({
    genre,
    titre: TITRES[genre],
    lignes: lignes.filter((l) => l.genre === genre),
  }));
}

/** Où en est une ligne. Plusieurs états à la fois : une partie au Parc, le reste manquant. */
export function etatsLigne(l: LignePlan): { ton: Ton; icon?: string; label: string }[] {
  if (l.genre === "son") return [{ ton: "neutre", label: "Indicatif" }];
  if (l.ignore) return [{ ton: "neutre", label: "Ignoré" }];
  if (l.modele_id === null) return [{ ton: "warning", label: "À associer" }];
  const etats: { ton: Ton; icon?: string; label: string }[] = [];
  if (l.a_ajouter > 0) etats.push({ ton: "info", icon: "add", label: `${l.a_ajouter} à ajouter` });
  if (l.manquant > 0) {
    etats.push({
      ton: "warning",
      icon: "warning",
      label: `${l.manquant} manquant${s(l.manquant)}`,
    });
  }
  if (etats.length === 0 && l.prevu > 0) {
    etats.push({ ton: "success", icon: "check", label: "Dans la prestation" });
  }
  return etats;
}

/** Colonne de gauche : ce type a-t-il trouvé son modèle au Parc ? */
export function iconeLigne(l: LignePlan): string {
  if (l.genre === "son") return "speaker";
  if (l.ignore) return "remove";
  return l.modele_id === null ? "radio_button_unchecked" : "check_circle";
}

export interface BilanPlan {
  prevu: number;
  deja: number;
  aAjouter: number;
  manquant: number;
  /** Unités dont on ne connaît pas encore le modèle. */
  aAssocier: number;
}

/** Le plan en cinq nombres. Le son et ce qu'on ignore n'y comptent pas. */
export function bilanPlan(lignes: LignePlan[]): BilanPlan {
  const bilan = { prevu: 0, deja: 0, aAjouter: 0, manquant: 0, aAssocier: 0 };
  for (const l of lignes) {
    if (l.genre === "son" || l.ignore) continue;
    bilan.prevu += l.prevu;
    bilan.deja += l.deja;
    bilan.aAjouter += l.a_ajouter;
    bilan.manquant += l.manquant;
    if (l.modele_id === null) bilan.aAssocier += l.prevu;
  }
  return bilan;
}

/** « 2 ajoutés, 1 déplacé ». */
export function resumeEcart(e: EcartPlan): string {
  return [
    e.ajoutes > 0 && `${e.ajoutes} ajouté${s(e.ajoutes)}`,
    e.retires > 0 && `${e.retires} retiré${s(e.retires)}`,
    e.deplaces > 0 && `${e.deplaces} déplacé${s(e.deplaces)}`,
  ]
    .filter(Boolean)
    .join(", ");
}
