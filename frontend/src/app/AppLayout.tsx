import { useLayoutEffect, useRef } from "react";
import { Outlet, useLocation, useMatches, useNavigationType } from "react-router-dom";
import { animer } from "@/lib/mouvement";
import { OfflineIndicator } from "@/shared/OfflineIndicator";
import { ongletActif } from "@/shared/onglets";
import { TabBar } from "@/shared/TabBar";

/** `handle` d'une route. */
export interface OptionsEcran {
  /** Prend la largeur de l'écran sur ordinateur. Sans lui, une colonne de téléphone. */
  large?: boolean;
  /** Écran de travail : toute la largeur, et la hauteur de la fenêtre, que l'écran partage
   *  entre des zones qui défilent chacune pour soi. */
  plein?: boolean;
}

const position = (): number => window.history.state?.idx ?? 0;

export function AppLayout() {
  const { pathname, state } = useLocation();
  const type = useNavigationType();
  const options = useMatches().map((m) => m.handle as OptionsEcran | undefined);
  const largeur = options.some((o) => o?.plein)
    ? "lg:h-full lg:max-w-[110rem] lg:px-8"
    : options.some((o) => o?.large)
      ? "lg:max-w-6xl lg:px-8"
      : "";
  const zone = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const prec = useRef({ pathname, idx: position() });

  useLayoutEffect(() => {
    const avant = prec.current;
    const idx = position();
    prec.current = { pathname, idx };
    // Filtres et modes changent l'URL sans changer d'écran : rien ne bouge.
    if (avant.pathname === pathname) return;
    // `main` survit au changement d'écran, son défilement aussi.
    if (zone.current) zone.current.scrollTop = 0;
    const recul = type === "POP" ? idx < avant.idx : state?.sens === "arriere";
    const lie = ongletActif(avant.pathname) === ongletActif(pathname);
    const dx = !lie ? 0 : recul ? -24 : 24;
    // Pas depuis 0 : une image vide entre deux écrans se verrait comme un clignotement.
    animer(
      page.current,
      { opacity: 0.35, ...(dx ? { transform: `translateX(${dx}px)` } : {}) },
      dx ? 240 : 160,
    );
  }, [pathname, state, type]);

  return (
    <div className="flex h-full flex-col">
      <main ref={zone} className="flex-1 overflow-y-auto overflow-x-hidden">
        <div ref={page} className={`mx-auto max-w-md px-4 py-4 ${largeur}`}>
          <Outlet />
        </div>
      </main>
      <OfflineIndicator />
      <TabBar />
    </div>
  );
}
