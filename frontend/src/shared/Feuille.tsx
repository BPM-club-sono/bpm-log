import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { usePresence } from "./usePresence";

/** Feuille qui monte du bas et y repart. Échap ou la croix la ferment, pas le voile : un doigt
 *  à côté ferait perdre la saisie. Dans un portail : hors de `main`, donc au-dessus
 *  de la barre d'onglets et hors des transitions de page. */
export function Feuille({
  ouverte,
  titre,
  onFermer,
  children,
}: {
  ouverte: boolean;
  titre: string;
  onFermer: () => void;
  children: ReactNode;
}) {
  const { monte, sort } = usePresence(ouverte);
  const id = useId();
  const fermer = useRef<HTMLButtonElement>(null);
  const onFermerRef = useRef(onFermer);
  useEffect(() => {
    onFermerRef.current = onFermer;
  }, [onFermer]);

  useEffect(() => {
    if (!ouverte) return;
    const origine = document.activeElement as HTMLElement | null;
    const racine = document.getElementById("root");
    const surTouche = (e: KeyboardEvent) => e.key === "Escape" && onFermerRef.current();
    fermer.current?.focus({ preventScroll: true });
    racine?.setAttribute("inert", "");
    window.addEventListener("keydown", surTouche);
    return () => {
      window.removeEventListener("keydown", surTouche);
      racine?.removeAttribute("inert");
      origine?.focus?.({ preventScroll: true });
    };
  }, [ouverte]);

  if (!monte) return null;
  return createPortal(
    <div
      className="voile fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      data-sort={sort || undefined}
      aria-hidden={sort || undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="feuille max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-line bg-bg p-4 sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id={id} className="text-lg font-bold">
            {titre}
          </h2>
          <button
            ref={fermer}
            type="button"
            onClick={onFermer}
            aria-label="Fermer"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-muted"
          >
            <Icon name="close" className="text-xl" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
