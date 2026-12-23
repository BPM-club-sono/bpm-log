import type { Categorie, EquipmentListItem } from "@/lib/types";
import { FeuilleFiltres, SectionPuces } from "@/shared/Filtres";
import { optionsFournisseur, TOUS } from "./filtreFournisseur";
import { ETATS, filtrerParc, niveauxCategories, type FiltreEtat, type Filtres } from "./filtreParc";
import { SectionCategories } from "./SectionCategories";

interface MenuFiltresProps {
  equipments: EquipmentListItem[];
  categories: Categorie[];
  filtres: Filtres;
  onPoser: (f: Partial<Filtres>) => void;
}

/** Menu des filtres du Parc : ce qu'est le matériel, son état, et à qui il est. */
export function MenuFiltres({
  ouvert,
  onFermer,
  nb,
  chargement,
  actif,
  onEffacer,
  ...props
}: MenuFiltresProps & {
  ouvert: boolean;
  onFermer: () => void;
  /** Combien passent les filtres. */
  nb: number;
  chargement: boolean;
  actif: boolean;
  onEffacer: () => void;
}) {
  return (
    <FeuilleFiltres
      ouverte={ouvert}
      titre="Filtrer le parc"
      onFermer={onFermer}
      actif={actif}
      onEffacer={onEffacer}
      voir={
        chargement
          ? "Voir la liste"
          : nb === 0
            ? "Aucun équipement"
            : `Voir ${nb} équipement${nb > 1 ? "s" : ""}`
      }
    >
      <Sections {...props} />
    </FeuilleFiltres>
  );
}

/** À part : ces comptes ne se font que feuille ouverte. */
function Sections({ equipments, categories, filtres, onPoser }: MenuFiltresProps) {
  const compter = (f: Partial<Filtres>) =>
    filtrerParc(equipments, categories, { ...filtres, ...f }).length;
  const sansCat = filtrerParc(equipments, categories, { ...filtres, categorie: "toutes" });

  return (
    <>
      <SectionCategories
        niveaux={niveauxCategories(categories, equipments, sansCat, filtres.categorie)}
        sansCategorie={
          equipments.some((e) => e.categorie_id === null)
            ? sansCat.filter((e) => e.categorie_id === null).length
            : null
        }
        valeur={filtres.categorie}
        onChange={(categorie) => onPoser({ categorie })}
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
        onBasculer={(v) => onPoser({ etats: basculer(filtres.etats, v) })}
      />
      <SectionPuces
        titre="Fournisseur"
        options={optionsFournisseur(equipments).map((o) => ({
          ...o,
          active: filtres.fournisseur === o.value,
          nb: compter({ fournisseur: o.value }),
        }))}
        onBasculer={(v) => onPoser({ fournisseur: filtres.fournisseur === v ? TOUS : v })}
      />
    </>
  );
}

function basculer(liste: FiltreEtat[], v: FiltreEtat): FiltreEtat[] {
  return liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v];
}
