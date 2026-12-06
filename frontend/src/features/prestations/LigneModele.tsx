import type { ModeleDispo } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { libelleDispo, titreMoins, titrePlus } from "./modeleLabels";

/** Ligne d'un modèle : « MH-100 · 4/6 dispo · [−] 2 [+] ». */
export function LigneModele({
  row,
  pending,
  onStep,
}: {
  row: ModeleDispo;
  pending: boolean;
  onStep: (sens: "ajout" | "retrait") => void;
}) {
  const r = row;
  return (
    <li
      data-testid={`modele-${r.nom}${r.fournisseur_nom ? ` · ${r.fournisseur_nom}` : ""}`}
      className="flex items-center gap-2 px-3 py-2.5"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          {r.nom}
          {r.fournisseur_nom && (
            <span className="flex-none rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
              {r.fournisseur_nom}
            </span>
          )}
        </p>
        <p className="text-xs text-fg-muted">
          {r.marque ? `${r.marque} · ` : ""}
          {libelleDispo(r)}
        </p>
      </div>
      {r.alloues > 0 && (
        <button
          type="button"
          onClick={() => onStep("retrait")}
          disabled={pending || r.retirables === 0}
          title={titreMoins(r)}
          aria-label={`Retirer un ${r.nom}`}
          className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-line disabled:opacity-40"
        >
          <Icon name="remove" className="text-lg" />
        </button>
      )}
      {r.alloues > 0 && (
        <span className="w-6 text-center text-sm font-semibold tabular-nums">{r.alloues}</span>
      )}
      <button
        type="button"
        onClick={() => onStep("ajout")}
        disabled={pending || r.dispo === 0}
        title={titrePlus(r)}
        aria-label={`Ajouter un ${r.nom}`}
        className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-line bg-bg-elev disabled:opacity-40"
      >
        <Icon name="add" className="text-lg" />
      </button>
    </li>
  );
}
