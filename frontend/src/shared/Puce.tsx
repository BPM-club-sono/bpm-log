import type { ButtonHTMLAttributes } from "react";
import { Icon } from "./Icon";

interface PuceProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active: boolean;
  /** L'active se retire d'un toucher : croix au lieu de la coche. */
  retirable?: boolean;
  /** Nombre en fin de puce. La coche prend sa place : la puce ne change pas de largeur, et
   *  ses voisines ne bougent pas sous le doigt. */
  nombre?: number;
}

/** Puce de filtre : 36 px à l'œil, 44 px sous le doigt. L'active porte une coche. */
export function Puce({
  active,
  retirable = false,
  nombre,
  className = "",
  children,
  ...rest
}: PuceProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`relative inline-flex h-9 flex-none items-center gap-1 rounded-full border px-3 text-sm font-medium transition-colors active:bg-surface-muted after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] ${
        active
          ? "border-accent-fg bg-accent-soft text-accent-fg"
          : "border-line-strong text-fg-muted hover:bg-surface-muted"
      } ${className}`}
      {...rest}
    >
      {active && !retirable && nombre === undefined && <Icon name="check" className="text-base" />}
      {children}
      {nombre !== undefined && (
        <span className="flex min-w-6 justify-center tabular-nums opacity-70">
          {active ? <Icon name="check" className="text-base" /> : nombre}
        </span>
      )}
      {active && retirable && <Icon name="close" className="text-base" />}
    </button>
  );
}

/** Rangée de puces : une seule ligne, qui défile jusqu'au bord de l'écran.
 *  `toutVoir` : à la ligne plutôt qu'au défilement, quand rien ne doit se cacher. */
export function Puces({
  label,
  toutVoir = false,
  children,
}: {
  label: string;
  toutVoir?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={
        toutVoir
          ? "flex flex-wrap gap-2 py-1"
          : "-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]"
      }
    >
      {children}
    </div>
  );
}
