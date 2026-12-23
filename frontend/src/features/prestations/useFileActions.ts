import { useCallback, useEffect, useRef, useState } from "react";

/** Envoie les gestes un par un, dans l'ordre, pendant que l'écran a déjà bougé. Taper
 *  quatre fois + ne perd rien ; `recharger` relit le serveur une seule fois, à la fin.
 *
 *  `vues` : les données d'avant le premier geste, tant qu'il en reste en route. L'écran y
 *  ajoute ses écarts locaux ; `finir` les efface dans le même rendu que l'arrivée des
 *  données neuves. Sinon un geste compterait double un instant, et le + s'éteindrait. */
export function useFileActions<T>(
  donnees: T,
  rappels: {
    recharger: () => Promise<unknown>;
    finir: () => void;
    onErreur: (e: unknown) => void;
  },
) {
  const chaine = useRef<Promise<void>>(Promise.resolve());
  const enAttente = useRef(0);
  const [fige, setFige] = useState<{ donnees: T } | null>(null);
  const actuels = useRef({ donnees, rappels });
  useEffect(() => {
    actuels.current = { donnees, rappels };
  });
  const envoyer = useCallback((action: () => Promise<unknown>) => {
    enAttente.current += 1;
    const { donnees } = actuels.current;
    setFige((f) => f ?? { donnees });
    chaine.current = chaine.current.then(async () => {
      try {
        await action();
      } catch (e) {
        actuels.current.rappels.onErreur(e);
      } finally {
        enAttente.current -= 1;
        if (enAttente.current === 0) {
          await actuels.current.rappels.recharger().catch(() => {});
          // Un geste fait pendant la relecture garde l'écran figé jusqu'à la suivante.
          if (enAttente.current === 0) {
            setFige(null);
            actuels.current.rappels.finir();
          }
        }
      }
    });
  }, []);
  return { envoyer, vues: fige ? fige.donnees : donnees };
}
