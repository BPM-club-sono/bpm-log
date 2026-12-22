import type { Categorie, EquipmentListItem } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Feuille } from "@/shared/Feuille";
import { Puce, Puces } from "@/shared/Puce";
import {
  ETATS,
  filtrerParc,
  niveauxCategories,
  type FiltreCategorie,
  type FiltreEtat,
  type Filtres,
} from "./filtreParc";

/** Menu des filtres du Parc. Chaque choix s'applique tout de suite : la liste change derrière
 *  et le bouton du bas dit combien il en reste. Ouvrir une catégorie fait apparaître ses
 *  sous-catégories dessous, sans déplacer celles qu'on voit déjà. */
export function MenuFiltres({
  ouvert,
  onFermer,
  equipments,
  categories,
  filtres,
  chargement,
  onCategorie,
  onEtats,
  onEffacer,
}: {
  ouvert: boolean;
  onFermer: () => void;
  equipments: EquipmentListItem[];
  categories: Categorie[];
  filtres: Filtres;
  chargement: boolean;
  onCategorie: (c: FiltreCategorie) => void;
  onEtats: (e: FiltreEtat[]) => void;
  onEffacer: () => void;
}) {
  const total = filtrerParc(equipments, categories, filtres).length;
  // Chaque nombre répond à « combien si je touche ça », les autres filtres restant posés.
  const sansCat = filtrerParc(equipments, categories, { ...filtres, categorie: "toutes" });
  const niveaux = niveauxCategories(categories, equipments, sansCat, filtres.categorie);
  const aRanger = equipments.some((e) => e.categorie_id === null);
  const actif = filtres.categorie !== "toutes" || filtres.etats.length > 0;

  return (
    <Feuille
      ouverte={ouvert}
      titre="Filtrer le parc"
      onFermer={onFermer}
      voileFerme
      hauteurFixe
      pied={
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onEffacer} disabled={!actif}>
            Tout effacer
          </Button>
          <Button onClick={onFermer} className="flex-1 tabular-nums">
            {chargement
              ? "Voir la liste"
              : total === 0
                ? "Aucun équipement"
                : `Voir ${total} équipement${total > 1 ? "s" : ""}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {niveaux.length > 0 && (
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
                      onClick={() =>
                        onCategorie(c.id === ouverte ? (parent?.id ?? "toutes") : c.id)
                      }
                    >
                      {c.nom}
                    </Puce>
                  ))}
                  {!parent && aRanger && (
                    <Puce
                      active={filtres.categorie === "aucune"}
                      nombre={sansCat.filter((e) => e.categorie_id === null).length}
                      onClick={() =>
                        onCategorie(filtres.categorie === "aucune" ? "toutes" : "aucune")
                      }
                    >
                      Sans catégorie
                    </Puce>
                  )}
                </Puces>
              </div>
            ))}
          </section>
        )}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">État</h3>
          <Puces label="État" toutVoir>
            {ETATS.map((e) => {
              const active = filtres.etats.includes(e.value);
              const nb =
                e.value === "archives" // une autre liste, pas encore chargée
                  ? undefined
                  : filtrerParc(equipments, categories, {
                      ...filtres,
                      etats: active ? filtres.etats : [...filtres.etats, e.value],
                    }).length;
              return (
                <Puce
                  key={e.value}
                  active={active}
                  nombre={nb}
                  onClick={() =>
                    onEtats(
                      active
                        ? filtres.etats.filter((x) => x !== e.value)
                        : [...filtres.etats, e.value],
                    )
                  }
                >
                  {e.label}
                </Puce>
              );
            })}
          </Puces>
        </section>
      </div>
    </Feuille>
  );
}
