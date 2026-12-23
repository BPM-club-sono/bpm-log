export const COURBE = "cubic-bezier(0.2, 0, 0, 1)";

const reduit = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Part de `depart` et rejoint le style normal de l'élément, sans rien laisser derrière.
 *  Mouvement réduit : le déplacement saute, le fondu reste. Muet sous jsdom. */
export function animer(
  el: HTMLElement | null,
  depart: { transform?: string; opacity?: number; backgroundColor?: string },
  duration: number,
): void {
  if (!el?.animate) return;
  const { transform, ...reste } = depart;
  const image = transform && !reduit() ? depart : reste;
  if (Object.keys(image).length === 0) return;
  for (const a of el.getAnimations()) if (a.id === "saut") a.cancel();
  el.animate([{ ...image, offset: 0 }], { duration, easing: COURBE, id: "saut" });
}

const VIBRATIONS = { ok: 40, echec: [60, 60, 60], fini: [30, 50, 30] };

/** Retour dans la main, là où on ne regarde pas l'écran. Android seulement : iOS n'a pas l'API. */
export function vibrer(quoi: keyof typeof VIBRATIONS): void {
  navigator.vibrate?.(VIBRATIONS[quoi]);
}
