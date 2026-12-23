/** Thème d'affichage (localStorage, réactif), même pattern que dashboardMode.
 *  « auto » suit l'appareil. index.html pose déjà le thème avant le premier
 *  affichage : garder les deux logiques alignées. */

import { useSyncExternalStore } from "react";

export type ChoixTheme = "auto" | "clair" | "sombre";

const KEY = "bpm.theme";
/** Couleur de la barre système : le `--bg` de chaque thème (src/theme.css). */
const COULEUR_BARRE = { clair: "#f4f6f9", sombre: "#0b0f14" } as const;

const listeners = new Set<() => void>();
const prefereClair = () => window.matchMedia?.("(prefers-color-scheme: light)");

function read(): ChoixTheme {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === "clair" || raw === "sombre" ? raw : "auto";
  } catch {
    return "auto";
  }
}

function appliquer(): void {
  const choix = read();
  const effectif =
    choix === "auto" ? (prefereClair()?.matches ? "clair" : "sombre") : choix;
  if (effectif === "clair") document.documentElement.dataset.theme = "clair";
  else delete document.documentElement.dataset.theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", COULEUR_BARRE[effectif]);
}

export const theme = {
  get: read,
  set(choix: ChoixTheme): void {
    try {
      if (choix === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choix);
    } catch {
      // Stockage indisponible : le choix ne survivra pas au rechargement.
    }
    appliquer();
    for (const l of listeners) l();
  },
  /** À appeler une fois au démarrage : applique le thème et suit l'appareil. */
  demarrer(): void {
    appliquer();
    prefereClair()?.addEventListener("change", appliquer);
  },
};

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function useTheme(): ChoixTheme {
  return useSyncExternalStore(subscribe, read, () => "auto");
}
