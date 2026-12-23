import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { nomAffiche } from "@/lib/nomAffiche";
import type { Modele } from "@/lib/types";
import { Icon } from "@/shared/Icon";

/** Ligne de modèle, à poser dans une `.liste` : ouvre la fiche du modèle. */
export function ModeleRow({ modele: m }: { modele: Modele }) {
  const nb = m.nb_unites ?? 0;
  return (
    <LigneMateriel
      titre={[nomAffiche(m), m.marque].filter(Boolean).join(" · ")}
      icone={<Icon name="category" className="text-xl" />}
      sous={<span>{m.categorie_chemin ?? m.categorie_nom ?? "Sans catégorie"}</span>}
      lien={`/modeles/${m.id}`}
      droite={
        <span className="pr-2 text-sm tabular-nums text-fg-muted">
          {nb} unité{nb > 1 ? "s" : ""}
        </span>
      }
    />
  );
}
