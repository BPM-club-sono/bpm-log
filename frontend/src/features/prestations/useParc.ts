import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Categorie, EquipmentListItem, ModeleDispo } from "@/lib/types";

export interface Parc {
  modeles: ModeleDispo[];
  fiches: EquipmentListItem[];
}

/** Le parc vu d'une prestation : comptes par modèle et fiches libres ou prises. Chargé une
 *  fois, cherché dans l'app ; `relire` remet les comptes à jour après un geste. */
export function useParc(prestaId: number, actif: boolean) {
  const [parc, setParc] = useState<Parc | null>(null);
  const [echec, setEchec] = useState(false);
  const tour = useRef(0);

  const lire = useCallback(
    async (avecFiches: boolean) => {
      if (!actif) return;
      const moi = ++tour.current;
      try {
        const [modeles, fiches] = await Promise.all([
          api<ModeleDispo[]>(`/prestations/${prestaId}/modeles?tous=true`),
          avecFiches
            ? api<EquipmentListItem[]>(`/equipments?pour_presta=${prestaId}`)
            : Promise.resolve(null),
        ]);
        setEchec(false);
        setParc((p) => ({
          // Une réponse lente n'écrase pas les comptes d'une lecture plus récente.
          modeles: p && moi !== tour.current ? p.modeles : modeles,
          fiches: fiches ?? p?.fiches ?? [],
        }));
      } catch {
        setEchec(true);
      }
    },
    [prestaId, actif],
  );
  const charger = useCallback(() => lire(true), [lire]);
  const relire = useCallback(() => lire(false), [lire]);
  useEffect(() => void charger(), [charger]);

  return { parc, echec, charger, relire };
}

/** Null tant qu'on ne sait pas : la liste attend, plutôt que de se ranger sous les yeux. */
export function useCategories(): Categorie[] | null {
  const [cats, setCats] = useState<Categorie[] | null>(null);
  useEffect(() => {
    let perime = false;
    void api<Categorie[]>("/categories")
      .catch(() => [])
      .then((c) => !perime && setCats(c));
    return () => {
      perime = true;
    };
  }, []);
  return cats;
}
