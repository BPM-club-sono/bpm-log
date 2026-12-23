import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";

/** Un lien qui a l'air d'un bouton. `primary` : l'action de l'écran, une seule à la fois. */
export function LienBouton({
  to,
  icon,
  variant = "ghost",
  className = "",
  children,
}: {
  to: string;
  icon?: string;
  variant?: "primary" | "ghost";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={`appui inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold ${
        variant === "primary"
          ? "bg-accent text-accent-on hover:bg-accent-hover"
          : "border border-line-strong hover:bg-surface-muted"
      } ${className}`}
    >
      {icon && <Icon name={icon} className="text-xl" />}
      {children}
    </Link>
  );
}
