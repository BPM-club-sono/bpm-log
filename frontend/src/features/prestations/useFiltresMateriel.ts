import { useSearchParams } from "react-router-dom";
import { lireCategorie, type FiltreCategorie } from "@/features/catalog/filtreParc";

/** Filtre gardé dans l'URL : revenir d'une fiche le retrouve. */
export function useFiltresMateriel() {
  const [params, setParams] = useSearchParams();
  const poser = (valeurs: { provenance?: string | null; categorie?: FiltreCategorie }) => {
    const next = new URLSearchParams(params);
    const ecrire = (cle: string, v: string | null) => (v ? next.set(cle, v) : next.delete(cle));
    if (valeurs.provenance !== undefined) ecrire("provenance", valeurs.provenance);
    if (valeurs.categorie !== undefined) {
      ecrire("categorie", valeurs.categorie === "toutes" ? null : String(valeurs.categorie));
    }
    setParams(next, { replace: true });
  };
  const provenance = params.get("provenance") ?? "tous";
  const categorie = lireCategorie(params.get("categorie"));
  return {
    provenance,
    categorie,
    actif: provenance !== "tous" || categorie !== "toutes",
    poser,
    effacer: () => poser({ provenance: null, categorie: "toutes" }),
  };
}
