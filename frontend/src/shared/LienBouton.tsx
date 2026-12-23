import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";

/** Un lien qui a l'air d'un bouton. `primary` : l'action de l'écran, une seule à la fois. */
export function LienBouton({
  to,
  icon,
  variant = "ghost",
  className = "",
  label,
  children,
}: {
  to: string;
  icon?: string;
  variant?: "primary" | "ghost";
  className?: string;
  /** Sans texte (`children`) : bouton carré, ce nom reste lu et montré au survol. */
  label?: string;
  children?: ReactNode;
}) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className={`appui inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold ${children ? "px-4" : "w-11"} ${
        variant === "primary"
          ? "bg-accent text-accent-on hover:bg-accent-hover"
          : "border border-line-strong hover:bg-surface-muted"
      } ${className}`}
    >
      {icon && <Icon name={icon} className={children ? "text-xl" : "text-2xl"} />}
      {children}
    </Link>
  );
}
