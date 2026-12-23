import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { lireCategorie } from "@/features/catalog/filtreParc";
import type { Categorie } from "@/lib/types";
import type { FiltreActif } from "@/shared/Filtres";
import type { Choix, FiltresMateriel } from "./filtresMateriel";

/** Filtres gardés dans l'URL : revenir d'une fiche les retrouve. */
export function useFiltresMateriel<E extends string>(
  etatsConnus: Choix<E>[],
  provenances: Choix[],
  cats: Categorie[],
) {
  const [params, setParams] = useSearchParams();
  const [categorie, etat, provenance] = ["categorie", "etat", "provenance"].map((c) =>
    params.get(c),
  );
  const filtres = useMemo<FiltresMateriel<E>>(() => {
    const demandes = (etat ?? "").split(",");
    return {
      categorie: lireCategorie(categorie),
      etats: etatsConnus.filter((e) => demandes.includes(e.value)).map((e) => e.value),
      provenance,
    };
  }, [categorie, etat, provenance, etatsConnus]);

  function poser(f: Partial<FiltresMateriel<E>>) {
    const next = new URLSearchParams(params);
    const ecrire = (cle: string, v: string | null) => (v ? next.set(cle, v) : next.delete(cle));
    if (f.categorie !== undefined) {
      ecrire("categorie", f.categorie === "toutes" ? null : String(f.categorie));
    }
    if (f.etats) ecrire("etat", f.etats.join(","));
    if (f.provenance !== undefined) ecrire("provenance", f.provenance);
    setParams(next, { replace: true });
  }

  const actifs: FiltreActif[] = [];
  if (filtres.categorie !== "toutes") {
    actifs.push({
      cle: "categorie",
      label:
        filtres.categorie === "aucune"
          ? "Sans catégorie"
          : (cats.find((c) => c.id === filtres.categorie)?.nom ?? "Catégorie"),
      retirer: () => poser({ categorie: "toutes" }),
    });
  }
  for (const e of etatsConnus.filter((x) => filtres.etats.includes(x.value))) {
    actifs.push({
      cle: e.value,
      label: e.label,
      retirer: () => poser({ etats: filtres.etats.filter((x) => x !== e.value) }),
    });
  }
  if (filtres.provenance !== null) {
    actifs.push({
      cle: "provenance",
      label: provenances.find((p) => p.value === filtres.provenance)?.label ?? "Provenance",
      retirer: () => poser({ provenance: null }),
    });
  }
  return {
    filtres,
    actifs,
    poser,
    effacer: () => poser({ categorie: "toutes", etats: [], provenance: null }),
  };
}
