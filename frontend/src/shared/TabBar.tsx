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
      <ul className="relative mx-auto flex max-w-md">
        <li
          aria-hidden
          className="glisse pointer-events-none absolute left-0 top-[7px] flex w-1/5 justify-center"
          style={{ transform: `translateX(${actif ? ONGLETS.indexOf(actif) * 100 : 0}%)` }}
        >
          <span className={`h-8 w-14 rounded-full bg-accent-soft ${actif ? "" : "hidden"}`} />
        </li>
        {ONGLETS.map((o) => {
          const on = o === actif;
          return (
            <li key={o.to} className="min-w-0 flex-1">
              <Link
                to={o.to}
                aria-current={on ? "page" : undefined}
                className={`relative flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium -outline-offset-2 transition-colors ${
                  on ? "text-accent-fg" : "text-fg-muted hover:text-fg"
                }`}
              >
                <span
                  className="flex h-8 w-14 items-center justify-center"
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
