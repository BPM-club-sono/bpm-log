import { useSyncExternalStore } from "react";

/** Le `lg` de Tailwind : les écrans réservés à l'ordinateur se chargent à partir de là. */
const requete = () => window.matchMedia("(min-width: 1024px)");

function abonner(changer: () => void) {
  const mq = requete();
  mq.addEventListener("change", changer);
  return () => mq.removeEventListener("change", changer);
}

/** Vrai sur un écran d'ordinateur, et suit le redimensionnement de la fenêtre. */
export function useOrdinateur(): boolean {
  return useSyncExternalStore(abonner, () => requete().matches);
}
