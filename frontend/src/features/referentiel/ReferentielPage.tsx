import { useSearchParams } from "react-router-dom";
import { Retour } from "@/shared/Retour";
import { CategoriesTab } from "./CategoriesTab";
import { ConnecteursTab } from "./ConnecteursTab";

type Onglet = "categories" | "connecteurs";

/** Fiches techniques (route historique `/referentiel`) : champs par catégorie et connecteurs.
 *  Staff modifie ; Tech consulte en lecture seule. */
export function ReferentielPage() {
  // Onglet dans l'URL : le retour depuis une fiche catégorie retrouve le bon onglet.
  const [params, setParams] = useSearchParams();
  const onglet: Onglet = params.get("onglet") === "connecteurs" ? "connecteurs" : "categories";
  const setOnglet = (o: Onglet) =>
    setParams(o === "categories" ? {} : { onglet: o }, { replace: true });

  return (
    <div className="space-y-4">
      <Retour to="/inventaire" label="Parc" />
      <h1 className="titre-ecran">Fiches techniques</h1>

      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
        {(
          [
            ["categories", "Catégories"],
            ["connecteurs", "Connecteurs"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={onglet === id}
            onClick={() => setOnglet(id)}
            className={`h-11 rounded-lg text-sm font-medium ${
              onglet === id ? "bg-surface-muted text-fg" : "text-fg-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {onglet === "categories" ? <CategoriesTab /> : <ConnecteursTab />}
    </div>
  );
}
