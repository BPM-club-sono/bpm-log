import { Link, useLocation } from "react-router-dom";
import { Icon } from "./Icon";
import { ongletActif, ONGLETS } from "./onglets";

/** Navigation principale : un onglet par chose que le club gère, plus le scan.
 *  L'onglet d'un domaine reste allumé sur tous ses écrans (voir onglets.ts). */
export function TabBar() {
  const { pathname } = useLocation();
  const actif = ongletActif(pathname);
  return (
    <nav
      aria-label="Navigation principale"
      className="border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-md">
        {ONGLETS.map((o) => {
          const on = o === actif;
          return (
            <li key={o.to} className="min-w-0 flex-1">
              <Link
                to={o.to}
                aria-current={on ? "page" : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium -outline-offset-2 transition-colors ${
                  on ? "text-accent-fg" : "text-fg-muted hover:text-fg"
                }`}
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                    on ? "bg-accent-soft" : ""
                  }`}
                >
                  <Icon name={o.icon} filled={on} className="text-2xl" />
                </span>
                {o.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
