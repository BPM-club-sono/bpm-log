import { Link } from "react-router-dom";
import { nomAffiche } from "@/lib/nomAffiche";
import type { Modele } from "@/lib/types";
import { Icon } from "@/shared/Icon";

/** Ligne de modèle, à poser dans une `.liste` : ouvre la fiche du modèle. */
export function ModeleRow({ modele: m }: { modele: Modele }) {
  const nb = m.nb_unites ?? 0;
  return (
    <li>
      <Link to={`/modeles/${m.id}`} className="ligne">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-fg-muted">
          <Icon name="category" className="text-xl" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {nomAffiche(m)}
            {m.marque && <span className="text-fg-muted"> · {m.marque}</span>}
          </p>
          <p className="truncate text-sm text-fg-muted">
            {m.categorie_chemin ?? m.categorie_nom ?? "Sans catégorie"}
          </p>
        </div>
        <span className="shrink-0 text-sm tabular-nums text-fg-muted">
          {nb} unité{nb > 1 ? "s" : ""}
        </span>
      </Link>
    </li>
  );
}
