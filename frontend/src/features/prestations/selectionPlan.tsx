import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { LignePlan } from "@/lib/types";
import { cleLigne } from "./planMvr";

export interface SelectionPlan {
  lignes: LignePlan[];
  /** La ligne sur laquelle on travaille ; null seulement si le plan n'a aucun matériel. */
  courante: LignePlan | null;
  /** `cle` vient de `cleLigne`. */
  selectionner: (cle: string) => void;
}

const Contexte = createContext<SelectionPlan | null>(null);

/** La sélection de l'écran du plan, en un seul endroit : la liste, les propositions et la
 *  vue de la structure la lisent et la changent. */
export function SelectionPlanProvider({
  lignes,
  children,
}: {
  lignes: LignePlan[];
  children: ReactNode;
}) {
  const [cle, setCle] = useState<string | null>(null);
  const courante =
    lignes.find((l) => cleLigne(l) === cle) ?? lignes.find((l) => l.a_choisir) ?? lignes[0] ?? null;
  // La ligne ouverte d'office reste la même quand son choix la retire des « à choisir ».
  if (courante && cleLigne(courante) !== cle) setCle(cleLigne(courante));
  const valeur = useMemo(() => ({ lignes, courante, selectionner: setCle }), [lignes, courante]);
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSelectionPlan(): SelectionPlan {
  const selection = useContext(Contexte);
  if (!selection) throw new Error("useSelectionPlan hors de SelectionPlanProvider");
  return selection;
}
