import { TOUS } from "@/features/catalog/filtreFournisseur";
import {
  niveauxCategories,
  type FiltreCategorie,
  type Rangeable,
} from "@/features/catalog/filtreParc";
import { SectionCategories } from "@/features/catalog/SectionCategories";
import type { Categorie } from "@/lib/types";
import { FeuilleFiltres, SectionPuces } from "@/shared/Filtres";
import type { Choix, FiltresMateriel } from "./filtresMateriel";

interface MenuMaterielProps<E extends string> {
  cats: Categorie[];
  filtres: FiltresMateriel<E>;
  etats: Choix<E>[];
  fournisseurs: Choix[];
  /** Tout ce que la liste contient, sans aucun filtre : décide des options proposées. */
  tout: Rangeable[];
  /** Ce que la liste contiendrait avec ces filtres. */
  avec: (f: FiltresMateriel<E>) => Rangeable[];
  onPoser: (f: Partial<FiltresMateriel<E>>) => void;
}

const total = (l: Rangeable[]) => l.reduce((n, x) => n + (x.poids ?? 1), 0);

/** Le menu de filtres d'une prestation, le même que celui du Parc. */
export function MenuMateriel<E extends string>({
  ouvert,
  titre,
  mot,
  onFermer,
  onEffacer,
  ...props
}: MenuMaterielProps<E> & {
  ouvert: boolean;
  titre: string;
  /** Ce qu'on compte, au singulier : « objet ». */
  mot: string;
  onFermer: () => void;
  onEffacer: () => void;
}) {
  const { filtres, avec } = props;
  const n = total(avec(filtres));
  return (
    <FeuilleFiltres
      ouverte={ouvert}
      titre={titre}
      onFermer={onFermer}
      onEffacer={onEffacer}
      actif={
        filtres.categorie !== "toutes" || filtres.etats.length > 0 || filtres.fournisseur !== TOUS
      }
      voir={n === 0 ? `Aucun ${mot}` : `Voir ${n} ${mot}${n > 1 ? "s" : ""}`}
    >
      <Sections {...props} />
    </FeuilleFiltres>
  );
}

/** À part : ces comptes ne se font que feuille ouverte. */
function Sections<E extends string>({
  cats,
  filtres,
  etats,
  fournisseurs,
  tout,
  avec,
  onPoser,
}: MenuMaterielProps<E>) {
  const sansFiltre: FiltresMateriel<E> = { categorie: "toutes", etats: [], fournisseur: TOUS };
  const nbTout = total(tout);
  // Une option qui garde tout ou rien n'apprend rien. Jugé sans les autres filtres : les
  // options ne bougent pas pendant qu'on choisit.
  const utile = (f: Partial<FiltresMateriel<E>>) => {
    const n = total(avec({ ...sansFiltre, ...f }));
    return n > 0 && n < nbTout;
  };
  const sansCat = avec({ ...filtres, categorie: "toutes" });

  const optionsEtat = etats
    .map(({ value, label }) => {
      const active = filtres.etats.includes(value);
      const avecLui = active ? filtres.etats : [...filtres.etats, value];
      return { value, label, active, nb: total(avec({ ...filtres, etats: avecLui })) };
    })
    .filter((o) => o.active || utile({ etats: [o.value] }));
  const optionsFournisseurs = fournisseurs
    .map(({ value, label }) => ({
      value,
      label,
      active: filtres.fournisseur === value,
      nb: total(avec({ ...filtres, fournisseur: value })),
    }))
    .filter((o) => o.active || utile({ fournisseur: o.value }));
  const niveaux = niveauxCategories(cats, tout, sansCat, filtres.categorie);

  if (niveaux.length + optionsEtat.length + optionsFournisseurs.length === 0) {
    return <p className="text-sm text-fg-muted">Rien à filtrer pour l'instant.</p>;
  }
  return (
    <>
      <SectionCategories
        niveaux={niveaux}
        sansCategorie={
          tout.some((x) => x.categorie_id === null)
            ? total(sansCat.filter((x) => x.categorie_id === null))
            : null
        }
        valeur={filtres.categorie}
        onChange={(categorie: FiltreCategorie) => onPoser({ categorie })}
      />
      <SectionPuces
        titre="État"
        options={optionsEtat}
        onBasculer={(v) =>
          onPoser({
            etats: filtres.etats.includes(v)
              ? filtres.etats.filter((x) => x !== v)
              : [...filtres.etats, v],
          })
        }
      />
      <SectionPuces
        titre="Fournisseur"
        options={optionsFournisseurs}
        onBasculer={(v) => onPoser({ fournisseur: filtres.fournisseur === v ? TOUS : v })}
      />
    </>
  );
}
