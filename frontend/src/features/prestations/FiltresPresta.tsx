import type { OptionFiltre } from "./filtrePresta";

/**
 * Chips de filtre par loueur. Masquées s'il y a moins de 2 groupes réels
 * (« Tous » + au moins deux autres options).
 */
export function FiltresPresta({
  options,
  valeur,
  onChange,
}: {
  options: OptionFiltre[];
  valeur: string;
  onChange: (valeur: string) => void;
}) {
  if (options.length <= 2) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.valeur}
          type="button"
          onClick={() => onChange(o.valeur)}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            valeur === o.valeur
              ? "border-accent-fg bg-accent-soft text-accent-fg"
              : "border-line bg-surface text-fg-muted"
          }`}
        >
          {o.libelle}
        </button>
      ))}
    </div>
  );
}
