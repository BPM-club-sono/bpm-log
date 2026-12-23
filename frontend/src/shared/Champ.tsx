import type { ReactNode } from "react";

/** Gabarit d'un champ de saisie : 44 px, 16 px de texte (en dessous, iOS zoome). */
export const CHAMP =
  "h-11 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3 text-base focus:border-accent-fg";

/** Libellé visible au-dessus de son champ. */
export function Champ({
  label,
  facultatif = false,
  children,
}: {
  label: string;
  facultatif?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 flex-1 space-y-1.5">
      <span className="block text-sm font-medium">
        {label}
        {facultatif && <span className="font-normal text-fg-muted"> (facultatif)</span>}
      </span>
      {children}
    </label>
  );
}

/** Choix unique entre quelques mots courts : des cases égales, l'active est teintée. */
export function Choix<T extends string>({
  label,
  options,
  valeur,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  valeur: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={valeur === o.value}
          onClick={() => onChange(o.value)}
          className={`h-11 rounded-xl border px-2 text-sm font-medium transition-colors ${
            valeur === o.value
              ? "border-accent-fg bg-accent-soft text-accent-fg"
              : "border-line-strong text-fg-muted hover:bg-surface-muted"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
