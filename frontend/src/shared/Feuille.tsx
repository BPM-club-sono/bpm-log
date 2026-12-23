import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { usePresence } from "./usePresence";

/** Feuille qui monte du bas et y repart. Échap ou la croix la ferment. Le voile seulement avec
 *  `voileFerme`, quand il n'y a pas de saisie à perdre. `pied` reste visible sous le pouce
 *  pendant que le contenu défile. Dans un portail : hors de `main`, donc au-dessus
 *  de la barre d'onglets et hors des transitions de page. */
export function Feuille({
  ouverte,
  titre,
  onFermer,
  voileFerme = false,
  hauteurFixe = false,
  pied,
  children,
}: {
  ouverte: boolean;
  titre: string;
  onFermer: () => void;
  voileFerme?: boolean;
  /** Pour un contenu qui change de taille : posée en bas, la feuille pousserait sinon ses
   *  boutons vers le haut, sous le doigt. */
  hauteurFixe?: boolean;
  pied?: ReactNode;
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
      onClick={voileFerme ? (e) => e.target === e.currentTarget && onFermer() : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`feuille flex w-full max-w-lg flex-col rounded-t-2xl border border-line bg-bg sm:rounded-2xl ${
          hauteurFixe ? "h-[82dvh]" : "max-h-[90dvh]"
        }`}
      >
        <div className="flex flex-none items-center justify-between px-4 pb-3 pt-4">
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
        <div
          className={`min-h-0 flex-1 overflow-y-auto px-4 ${pied ? "pb-4" : "pb-[max(1rem,env(safe-area-inset-bottom))]"}`}
        >
          {children}
        </div>
        {pied && (
          <div className="flex-none border-t border-line px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {pied}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
