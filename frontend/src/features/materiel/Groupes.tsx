import type { ReactNode } from "react";
import type { Groupe } from "./categories";

/** Les sections d'une liste de matériel, une par catégorie. */
export function Groupes<T>({
  groupes,
  compter,
  children,
}: {
  groupes: Groupe<T>[];
  /** Nombre affiché dans le titre. */
  compter?: (items: T[]) => number;
  children: (items: T[]) => ReactNode;
}) {
  return groupes.map((g) => (
    <section key={g.cle} className="space-y-2">
      {g.nom && (
        <h2 className="text-sm font-medium text-fg-muted">
          {g.nom}
          {compter && ` · ${compter(g.items)}`}
        </h2>
      )}
      {children(g.items)}
    </section>
  ));
}
