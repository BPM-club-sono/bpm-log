import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

type Ouverts = Record<string, boolean>;

/** Par visite d'écran (clé d'historique) : une nouvelle visite repart tout replié. */
const memoire = new Map<string, Ouverts>();

/** Piles et flights dépliés à la main, retrouvés en revenant d'une fiche. */
export function useOuverts() {
  const { key } = useLocation();
  const [ouverts, setOuverts] = useState<Ouverts>(() => memoire.get(key) ?? {});
  // Un filtre posé remplace la clé ; plusieurs listes de l'écran partagent la même.
  useEffect(() => {
    memoire.set(key, { ...memoire.get(key), ...ouverts });
  }, [key, ouverts]);
  return {
    ouverts,
    basculer: (cle: string, ouvert: boolean) => setOuverts((o) => ({ ...o, [cle]: ouvert })),
  };
}
