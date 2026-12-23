import { useCallback, useEffect, useRef } from "react";

/** Envoie les gestes un par un, dans l'ordre, pendant que l'écran a déjà bougé. Taper
 *  quatre fois + ne perd rien ; `onVide` relit le serveur une seule fois, à la fin. */
export function useFileActions(onVide: () => Promise<void>, onErreur: (e: unknown) => void) {
  const chaine = useRef<Promise<void>>(Promise.resolve());
  const enAttente = useRef(0);
  const rappels = useRef({ onVide, onErreur });
  useEffect(() => {
    rappels.current = { onVide, onErreur };
  });
  return useCallback((action: () => Promise<unknown>) => {
    enAttente.current += 1;
    chaine.current = chaine.current.then(async () => {
      try {
        await action();
      } catch (e) {
        rappels.current.onErreur(e);
      } finally {
        enAttente.current -= 1;
        if (enAttente.current === 0) await rappels.current.onVide().catch(() => {});
      }
    });
  }, []);
}
