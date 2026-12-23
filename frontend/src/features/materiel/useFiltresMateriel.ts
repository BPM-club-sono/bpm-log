import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { Categorie } from "@/lib/types";
import type { FiltreActif } from "@/shared/Filtres";
import { lireCategorie } from "./categories";
import { BPM, lireFournisseur, TOUS } from "./filtreFournisseur";
import type { Choix, FiltresMateriel } from "./filtres";

/** Filtres gardés dans l'URL : revenir d'une fiche les retrouve. */
export function useFiltresMateriel<E extends string>(
  etatsConnus: Choix<E>[],
  fournisseurs: Choix[],
  cats: Categorie[],
  /** Fournisseur choisi d'office. */
  defaut: string,
) {
  const [params, setParams] = useSearchParams();
  const [categorie, etat, demande] = ["categorie", "etat", "fournisseur"].map((c) =>
    params.get(c),
  );
  const fournisseur = lireFournisseur(demande, defaut);
  const filtres = useMemo<FiltresMateriel<E>>(() => {
    const demandes = (etat ?? "").split(",");
    return {
      categorie: lireCategorie(categorie),
      etats: etatsConnus.filter((e) => demandes.includes(e.value)).map((e) => e.value),
      fournisseur,
    };
  }, [categorie, etat, fournisseur, etatsConnus]);

  function poser(f: Partial<FiltresMateriel<E>>) {
    const next = new URLSearchParams(params);
    const ecrire = (cle: string, v: string | null) => (v ? next.set(cle, v) : next.delete(cle));
    if (f.categorie !== undefined) {
      ecrire("categorie", f.categorie === "toutes" ? null : String(f.categorie));
    }
    if (f.etats) ecrire("etat", f.etats.join(","));
    if (f.fournisseur !== undefined) {
      ecrire("fournisseur", f.fournisseur === defaut ? null : f.fournisseur);
    }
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
  if (filtres.fournisseur !== TOUS) {
    actifs.push({
      cle: "fournisseur",
      label:
        filtres.fournisseur === BPM
          ? "BPM"
          : (fournisseurs.find((f) => f.value === filtres.fournisseur)?.label ?? "Fournisseur"),
      retirer: () => poser({ fournisseur: TOUS }),
    });
  }
  return {
    filtres,
    actifs,
    poser,
    effacer: () => poser({ categorie: "toutes", etats: [], fournisseur: TOUS }),
  };
}
