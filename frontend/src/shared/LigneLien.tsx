import { Link } from "react-router-dom";
import { Icon } from "./Icon";

interface LigneLienProps {
  to: string;
  icon: string;
  label: string;
  /** Ce qu'on trouve derrière, en quelques mots. */
  hint?: string;
  /** Compteur affiché à droite. */
  value?: number | string;
  /** Couleur de l'icône quand la ligne réclame une action. */
  alerte?: "danger" | "warning";
}

/** Ligne de menu à poser dans une `.liste` : icône, libellé, indice, chevron. */
export function LigneLien({ to, icon, label, hint, value, alerte }: LigneLienProps) {
  const couleur =
    alerte === "danger"
      ? "text-danger-fg"
      : alerte === "warning"
        ? "text-warning-fg"
        : "text-fg-muted";
  return (
    <li>
      <Link to={to} className="ligne min-h-14">
        <Icon name={icon} className={`text-xl ${couleur}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{label}</span>
          {hint && <span className="block truncate text-sm text-fg-muted">{hint}</span>}
        </span>
        {value !== undefined && (
          <span className="font-semibold tabular-nums">{value}</span>
        )}
        <Icon name="chevron_right" className="text-xl text-fg-muted" />
      </Link>
    </li>
  );
}
