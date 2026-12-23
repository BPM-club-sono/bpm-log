import { Link } from "react-router-dom";
import type { Categorie } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { pluriel } from "./shared";
import type { StatsCategorie } from "./stats";

/** Ligne d'une catégorie, comme le Parc : s'ouvre sur sa fiche. Dans l'arbre, un
 *  chevron déplie ses sous-catégories et `niveau` décale la ligne. */
export function CategorieRow({
  categorie,
  stats,
  niveau = 0,
  arbre = false,
  ouvert,
  onToggle,
  surTitre,
}: {
  categorie: Categorie;
  stats: StatsCategorie | undefined;
  niveau?: number;
  /** Vue arbre : réserve la place du chevron pour aligner les lignes. */
  arbre?: boolean;
  /** Défini seulement si la catégorie a des enfants et qu'on peut la déplier. */
  ouvert?: boolean;
  onToggle?: () => void;
  /** Ex. le chemin des parents, en recherche. */
  surTitre?: string;
}) {
  const s = stats ?? { enfants: 0, champs: 0, champsTotal: 0, modeles: 0 };
  const details = [
    s.enfants > 0 && pluriel(s.enfants, "sous-catégorie"),
    pluriel(s.champsTotal, "champ"),
    categorie.description,
  ].filter(Boolean);

  return (
    <li className="flex items-stretch" style={{ paddingLeft: `${niveau * 1.25}rem` }}>
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={ouvert}
          aria-label={`${ouvert ? "Replier" : "Déplier"} ${categorie.nom}`}
          className="flex w-12 flex-none items-center justify-center text-fg-muted"
        >
          <Icon name="chevron_right" className={`tourne text-xl ${ouvert ? "rotate-90" : ""}`} />
        </button>
      ) : (
        arbre && (
          <span className="flex w-12 flex-none items-center justify-center text-fg-muted" aria-hidden>
            <Icon name="folder" className="text-xl" />
          </span>
        )
      )}
      <Link
        to={`/referentiel/categories/${categorie.id}`}
        className={`ligne min-h-16 min-w-0 flex-1 ${arbre ? "pl-0" : ""}`}
      >
        {!arbre && <Icon name="folder" className="text-xl text-fg-muted" />}
        <span className="min-w-0 flex-1">
          {surTitre && <span className="block truncate text-sm text-fg-muted">{surTitre}</span>}
          <span className="block truncate font-medium">{categorie.nom}</span>
          <span className="block truncate text-sm text-fg-muted">{details.join(", ")}</span>
        </span>
        <span className="flex-none text-sm tabular-nums text-fg-muted">
          {pluriel(s.modeles, "modèle")}
        </span>
      </Link>
    </li>
  );
}
