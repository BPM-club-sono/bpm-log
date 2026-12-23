import { Puce, Puces } from "@/shared/Puce";
import type { FiltreCategorie, NiveauCategories } from "./categories";

/** Ouvrir une catégorie fait apparaître ses sous-catégories dessous, sans déplacer celles
 *  qu'on voit déjà. */
export function SectionCategories({
  niveaux,
  sansCategorie,
  valeur,
  onChange,
}: {
  niveaux: NiveauCategories[];
  /** Combien n'en ont pas ; null si tout est rangé. */
  sansCategorie: number | null;
  valeur: FiltreCategorie;
  onChange: (c: FiltreCategorie) => void;
}) {
  if (niveaux.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Catégorie</h3>
      {niveaux.map(({ parent, ouverte, choix }) => (
        <div
          key={parent?.id ?? "racines"}
          className={parent ? "entree border-l-2 border-accent-fg pl-3" : ""}
        >
          {parent && <p className="text-xs text-fg-muted">Dans {parent.nom}</p>}
          <Puces label={parent ? `Dans ${parent.nom}` : "Catégorie"} toutVoir>
            {choix.map(({ categorie: c, nb }) => (
              <Puce
                key={c.id}
                active={c.id === ouverte}
                nombre={nb}
                onClick={() => onChange(c.id === ouverte ? (parent?.id ?? "toutes") : c.id)}
              >
                {c.nom}
              </Puce>
            ))}
            {!parent && sansCategorie !== null && (
              <Puce
                active={valeur === "aucune"}
                nombre={sansCategorie}
                onClick={() => onChange(valeur === "aucune" ? "toutes" : "aucune")}
              >
                Sans catégorie
              </Puce>
            )}
          </Puces>
        </div>
      ))}
    </section>
  );
}
