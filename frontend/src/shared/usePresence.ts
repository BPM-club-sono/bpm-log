import { useEffect, useState } from "react";

/** Garde un élément monté le temps de sa sortie. Minuterie et non `transitionend` :
 *  l'évènement ne vient pas si la transition est coupée, réduite ou l'onglet caché. */
export function usePresence(ouvert: boolean, duree = 160): { monte: boolean; sort: boolean } {
  const [monte, setMonte] = useState(ouvert);
  if (ouvert && !monte) setMonte(true);
  useEffect(() => {
    if (ouvert || !monte) return;
    const t = setTimeout(() => setMonte(false), duree);
    return () => clearTimeout(t);
  }, [ouvert, monte, duree]);
  return { monte, sort: monte && !ouvert };
}

/** Vrai seulement si `actif` dure depuis `ms` : ce qui est bref ne se montre pas. */
export function useDepuis(actif: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!actif) return;
    const t = setTimeout(() => setLong(true), ms);
    return () => {
      clearTimeout(t);
      setLong(false);
    };
  }, [actif, ms]);
  return actif && long;
}
