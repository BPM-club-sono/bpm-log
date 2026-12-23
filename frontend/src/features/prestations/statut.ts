import type { Allocation, StatutPrestation } from "@/lib/types";
import type { Ton } from "@/shared/Badge";

export const STATUT_BADGE: Record<
  StatutPrestation,
  { label: string; ton: Ton; icon?: string }
> = {
  Ebauche: { label: "Ébauche", ton: "neutre", icon: "edit" },
  En_preparation: { label: "En préparation", ton: "info", icon: "inventory_2" },
  En_cours: { label: "En cours", ton: "direct" },
  Terminee: { label: "Terminée", ton: "neutre", icon: "check" },
};

/**
 * Statut déduit du pointage — miroir de `recalculer_statut` côté serveur
 * (backend/app/services/prestation_statut.py).
 *
 * Sert à l'affichage optimiste : hors-ligne, le serveur ne tranchera qu'à la
 * synchro, mais le badge doit suivre le pointage tout de suite. `Terminee` est
 * terminal : seules la clôture et la réouverture (en ligne) en sortent.
 */
export function derivePrestaStatut(
  allocs: Allocation[],
  statutActuel: StatutPrestation,
): StatutPrestation {
  if (statutActuel === "Terminee") return "Terminee";
  let prevu = 0;
  let sorti = 0;
  for (const a of allocs) {
    prevu += a.quantite;
    sorti += a.quantite_sortie;
  }
  if (sorti <= 0) return "Ebauche";
  if (prevu > 0 && sorti >= prevu) return "En_cours";
  return "En_preparation";
}
