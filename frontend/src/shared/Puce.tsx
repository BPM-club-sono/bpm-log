import type { ButtonHTMLAttributes } from "react";
import { Icon } from "./Icon";

interface PuceProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active: boolean;
}

/** Puce de filtre : 36 px à l'œil, 44 px sous le doigt. L'active porte une coche. */
export function Puce({ active, className = "", children, ...rest }: PuceProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`relative inline-flex h-9 flex-none items-center gap-1 rounded-full border px-3 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] ${
        active
          ? "border-accent-fg bg-accent-soft text-accent-fg"
          : "border-line-strong text-fg-muted hover:bg-surface-muted"
      } ${className}`}
      {...rest}
    >
      {active && <Icon name="check" className="text-base" />}
      {children}
    </button>
  );
}

/** Rangée de puces : une seule ligne, qui défile jusqu'au bord de l'écran. */
export function Puces({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]"
    >
      {children}
    </div>
  );
}
