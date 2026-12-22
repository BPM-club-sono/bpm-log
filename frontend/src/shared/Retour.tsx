import { Link } from "react-router-dom";
import { Icon } from "./Icon";

/** Lien vers l'écran parent, nommé d'après lui. 44 px de haut sous le doigt. */
export function Retour({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      state={{ sens: "arriere" }}
      className="-my-2 inline-flex h-11 min-w-0 items-center gap-1 text-sm font-medium text-fg-muted hover:text-fg"
    >
      <Icon name="arrow_back" className="text-xl" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
