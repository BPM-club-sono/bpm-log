import type { Categorie, EquipmentListItem } from "@/lib/types";
import { FeuilleFiltres, SectionPuces } from "@/shared/Filtres";
import {
  ETATS,
  filtrerParc,
  niveauxCategories,
  type FiltreCategorie,
  type FiltreEtat,
  type Filtres,
} from "./filtreParc";
import { SectionCategories } from "./SectionCategories";

/** Menu des filtres du Parc : ce qu'est le matériel, puis dans quel état il est. */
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
  const compter = (f: Partial<Filtres>) =>
    filtrerParc(equipments, categories, { ...filtres, ...f }).length;
  const total = compter({});
  const sansCat = filtrerParc(equipments, categories, { ...filtres, categorie: "toutes" });

  return (
    <FeuilleFiltres
      ouverte={ouvert}
      titre="Filtrer le parc"
      onFermer={onFermer}
      actif={filtres.categorie !== "toutes" || filtres.etats.length > 0}
      onEffacer={onEffacer}
      voir={
        chargement
          ? "Voir la liste"
          : total === 0
            ? "Aucun équipement"
            : `Voir ${total} équipement${total > 1 ? "s" : ""}`
      }
    >
      <SectionCategories
        niveaux={niveauxCategories(categories, equipments, sansCat, filtres.categorie)}
        sansCategorie={
          equipments.some((e) => e.categorie_id === null)
            ? sansCat.filter((e) => e.categorie_id === null).length
            : null
        }
        valeur={filtres.categorie}
        onChange={onCategorie}
      />
      <SectionPuces
        titre="État"
        options={ETATS.map(({ value, label }) => {
          const active = filtres.etats.includes(value);
          return {
            value,
            label,
            active,
            // Les archives sont une autre liste, pas encore chargée.
            nb:
              value === "archives"
                ? undefined
                : compter({ etats: active ? filtres.etats : [...filtres.etats, value] }),
          };
        })}
        onBasculer={(v) => onEtats(basculer(filtres.etats, v))}
      />
    </FeuilleFiltres>
  );
}

function basculer<T>(liste: T[], v: T): T[] {
  return liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v];
}
