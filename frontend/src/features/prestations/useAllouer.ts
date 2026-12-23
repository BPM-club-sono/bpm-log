import { useCallback, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { normaliser } from "@/lib/barcode";
import type { Allocation } from "@/lib/types";
import { useToast } from "@/shared/Toast";
import { codeExact } from "./filtrePresta";

/** Allouer une fiche précise, avec son contenu si c'est un flight. */
export function useAllouer(prestaId: number) {
  const { toast } = useToast();
  return useCallback(
    async (id: number, quantite: number): Promise<Allocation> => {
      const res = await api<Allocation>(`/prestations/${prestaId}/allocations`, {
        method: "POST",
        // Contenu toujours demandé : sans effet pour une fiche qui n'est pas un flight.
        body: { equipment_id: id, quantite, inclure_contenu: true },
      });
      const n = res.contenu_ignore ?? 0;
      if (n > 0) {
        const s = n > 1 ? "s" : "";
        toast(`${n} objet${s} du flight non ajouté${s} (HS ou déjà pris).`, "info");
      }
      return res;
    },
    [prestaId, toast],
  );
}

/** Entrée dans la recherche (douchette) : un code-barres exact ajoute la fiche. */
export function useEntreeCode(
  prestaId: number,
  allocs: Allocation[],
  onReload: () => Promise<unknown>,
) {
  const { toast } = useToast();
  const allouer = useAllouer(prestaId);
  const [occupe, setOccupe] = useState(false);
  /** Vrai si la fiche a été ajoutée : le champ peut se vider. */
  return async (q: string): Promise<boolean> => {
    if (!q || occupe) return false;
    const deja = codeExact(allocs, q);
    if (deja) {
      toast(`« ${deja.equipment_nom} » est déjà dans la prestation.`, "info");
      return false;
    }
    setOccupe(true);
    try {
      const fiche = await api<{ id: number; nom: string }>(
        `/equipments/by-barcode/${encodeURIComponent(normaliser(q))}`,
      );
      await allouer(fiche.id, 1);
      toast(`« ${fiche.nom} » ajouté.`, "success");
      await onReload();
      return true;
    } catch (e) {
      // 404 : ce n'est pas un code, les résultats restent affichés.
      if (!(e instanceof ApiError && e.status === 404)) {
        toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
      }
      return false;
    } finally {
      setOccupe(false);
    }
  };
}
