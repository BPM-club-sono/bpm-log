import { useState } from "react";
import { Icon } from "./Icon";
import { Saut } from "./Saut";

const BOUTON =
  "touche flex h-11 w-11 flex-none items-center justify-center rounded-lg border border-line-strong text-fg disabled:border-line disabled:text-fg-subtle disabled:opacity-60";

interface QuantiteProps {
  valeur: number;
  /** Absent = bouton inactif : la zone garde sa place et sa largeur. */
  onMoins?: () => void;
  onPlus?: () => void;
  libelleMoins: string;
  libellePlus: string;
  /** Présent = le nombre est un champ : douze câbles se tapent, ils ne se comptent pas. */
  onSaisir?: (n: number) => void;
  libelleSaisie?: string;
  /** L'objectif est atteint : le nombre passe en vert. */
  complet?: boolean;
}

/** « − n + » : trois cases de 44 px, toujours là, pour que les colonnes tombent
 *  au même endroit d'une ligne à l'autre. */
export function Quantite({
  valeur,
  onMoins,
  onPlus,
  libelleMoins,
  libellePlus,
  onSaisir,
  libelleSaisie,
  complet = false,
}: QuantiteProps) {
  const [saisie, setSaisie] = useState<string | null>(null);

  function valider() {
    const n = Number.parseInt(saisie ?? "", 10);
    setSaisie(null);
    if (Number.isFinite(n) && n !== valeur) onSaisir?.(n);
  }

  return (
    <div className="flex w-[132px] flex-none items-center">
      <button
        type="button"
        onClick={onMoins}
        disabled={!onMoins}
        aria-label={libelleMoins}
        className={BOUTON}
      >
        <Icon name="remove" className="text-xl" />
      </button>
      {onSaisir ? (
        <input
          inputMode="numeric"
          value={saisie ?? String(valeur)}
          aria-label={libelleSaisie}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setSaisie(e.target.value.replace(/\D/g, "").slice(0, 4))}
          onBlur={valider}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setSaisie(null);
          }}
          className={`mx-0.5 h-11 w-10 flex-none rounded-lg bg-surface-muted text-center text-base font-semibold tabular-nums ${
            complet ? "text-success-fg" : ""
          }`}
        />
      ) : (
        <span className="flex h-11 w-11 flex-none items-center justify-center text-base font-semibold">
          <Saut valeur={valeur} className={`tabular-nums ${complet ? "text-success-fg" : ""}`}>
            {valeur}
          </Saut>
        </span>
      )}
      <button
        type="button"
        onClick={onPlus}
        disabled={!onPlus}
        aria-label={libellePlus}
        className={BOUTON}
      >
        <Icon name="add" className="text-xl" />
      </button>
    </div>
  );
}

/** Le même nombre, sans les boutons : il tombe dans la colonne du +. */
export function NombreSeul({ valeur }: { valeur: number }) {
  return (
    <span className="flex h-11 w-11 flex-none items-center justify-center text-base font-semibold tabular-nums">
      {valeur}
    </span>
  );
}
