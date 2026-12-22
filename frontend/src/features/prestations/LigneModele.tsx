import type { ModeleDispo } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { nomAffiche } from "@/lib/nomAffiche";
import { BadgeLocation } from "./LigneAlloc";
import { libelleDispo, titreMoins, titrePlus } from "./modeleLabels";
import { Saut } from "@/shared/Saut";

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
          {nomAffiche(r)}
          {r.fournisseur_nom && <BadgeLocation code={r.fournisseur_code} />}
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
          className="touche flex h-11 w-11 flex-none items-center justify-center rounded-lg border border-line-strong disabled:opacity-40"
        >
          <Icon name="remove" className="text-lg" />
        </button>
      )}
      {r.alloues > 0 && (
        <Saut valeur={r.alloues} className="w-6 text-center text-sm font-semibold tabular-nums">
          {r.alloues}
        </Saut>
      )}
      <button
        type="button"
        onClick={() => onStep("ajout")}
        disabled={pending || r.dispo === 0}
        title={titrePlus(r)}
        aria-label={`Ajouter un ${r.nom}`}
        className="touche flex h-11 w-11 flex-none items-center justify-center rounded-lg border border-line-strong bg-surface-muted disabled:opacity-40"
      >
        <Icon name="add" className="text-lg" />
      </button>
    </li>
  );
}
