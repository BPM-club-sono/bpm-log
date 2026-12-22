import { Link } from "react-router-dom";
import type { TypePrestation } from "@/lib/types";
import { libellesPointage } from "./pointageLibelles";

/** Accès direct aux deux pointages d'une prestation, sans passer par sa fiche. */
export function RaccourcisPointage({
  presta,
}: {
  presta: { id: number; nom: string; type: TypePrestation };
}) {
  const libelles = libellesPointage(presta.type);
  return (
    <div className="grid grid-cols-2 gap-2">
      {[
        { mode: "sortie", label: libelles.pointerSortie },
        { mode: "retour", label: libelles.pointerRetour },
      ].map((p) => (
        <Link
          key={p.mode}
          to={`/prestations/${presta.id}?mode=${p.mode}`}
          aria-label={`${p.label}, ${presta.nom}`}
          className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-xl border border-line-strong px-1 text-sm font-semibold transition-colors hover:bg-surface-muted"
        >
          {p.label}
        </Link>
      ))}
    </div>
  );
}
