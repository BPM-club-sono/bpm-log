import type { Allocation, TypePrestation } from "@/lib/types";
import { avancement, pointables } from "./pointage";
import { estHs } from "./presta";
import { rapportCloture } from "./rapportCloture";

export type Etape = "materiel" | "sortie" | "retour" | "cloture";

const s = (n: number) => (n > 1 ? "s" : "");

/** La prochaine chose à faire, déduite du pointage. Rien n'est verrouillé pour autant. */
export function etapeSuivante(allocs: Allocation[], type: TypePrestation): Etape {
  if (allocs.length === 0) return "materiel";
  const sortie = avancement(allocs, type, "sortie");
  const retour = avancement(allocs, type, "retour");
  // Le retour a commencé : ce qui n'est pas parti ne partira plus.
  if (sortie.fait < sortie.total && retour.fait === 0) return "sortie";
  if (retour.fait < retour.total) return "retour";
  return "cloture";
}

/** Où en est chaque étape, en une ligne : le compte réel plutôt qu'un simple état. */
export function resumesEtapes(
  allocs: Allocation[],
  type: TypePrestation,
  terminee: boolean,
): Record<Etape, string> {
  const objets = allocs.reduce((n, a) => n + a.quantite, 0);
  const hs = allocs.filter(estHs).length;
  const sortie = avancement(allocs, type, "sortie");
  const retour = avancement(allocs, type, "retour");
  const dehors = allocs.reduce(
    (n, a) => n + Math.max(0, a.quantite_sortie - a.quantite_retournee),
    0,
  );
  // Le loué se reçoit : sans ce mot, on cherche où noter une livraison.
  const aRecevoir =
    type === "Externe"
      ? pointables(allocs, type)
          .filter((a) => a.equipment_externe)
          .reduce((n, a) => n + Math.max(0, a.quantite - a.quantite_sortie), 0)
      : 0;
  const anomalies = rapportCloture(allocs).anomalies;

  const etat = (a: { fait: number; total: number }, vide: string) =>
    a.total === 0 ? vide : a.fait === 0 ? "Pas commencé" : `${a.fait} sur ${a.total}`;

  return {
    materiel:
      objets === 0
        ? "Aucun matériel"
        : `${objets} objet${s(objets)}${!terminee && hs > 0 ? `, ${hs} HS` : ""}`,
    sortie:
      etat(sortie, "Rien à pointer") +
      (!terminee && aRecevoir > 0 ? `, ${aRecevoir} location${s(aRecevoir)} à recevoir` : ""),
    retour: etat(retour, sortie.total === 0 ? "Rien à pointer" : "Rien n'est sorti"),
    cloture: terminee
      ? anomalies > 0
        ? `${anomalies} anomalie${s(anomalies)}`
        : "Tout est rentré"
      : dehors > 0
        ? `${dehors} objet${s(dehors)} encore dehors`
        : "Rien n'est dehors",
  };
}
