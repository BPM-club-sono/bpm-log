import type { Prestation } from "@/lib/types";
import { temporalite } from "@/lib/prestationDate";

// En cours d'abord, puis finie mais pas clôturée (retour attendu), puis à venir.
const RANG = { en_cours: 0, passee: 1, a_venir: 2 } as const;

/** Les prestations qu'on a le plus de chances de pointer maintenant. */
export function aPointer<
  P extends Pick<Prestation, "id" | "statut" | "date_debut" | "date_fin">,
>(prestations: P[], max = 2): P[] {
  const rang = (p: P) => {
    const t = temporalite(p.date_debut, p.date_fin);
    return t ? RANG[t] : 3;
  };
  const jour = (p: P) => p.date_debut ?? "9999";
  return prestations
    .filter((p) => p.statut !== "Terminee")
    .sort((a, b) => rang(a) - rang(b) || jour(a).localeCompare(jour(b)) || a.id - b.id)
    .slice(0, max);
}
