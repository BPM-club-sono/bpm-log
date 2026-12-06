// Recherche insensible aux accents, à la casse et à l'ordre des mots.
// Miroir de backend/app/services/recherche.py : même règle des deux côtés.

/** Retire diacritiques, passe en minuscules, œ→oe, æ→ae, × → x, compacte les espaces. */
export function normaliserRecherche(s: string): string {
  return s
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/×/g, "x")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Chaque mot de `q` doit apparaître dans au moins un des champs. `q` vide = tout correspond. */
export function correspond(q: string, ...champs: (string | null | undefined)[]): boolean {
  const mots = normaliserRecherche(q).split(" ").filter(Boolean);
  if (mots.length === 0) return true;
  const textes = champs.map((c) => normaliserRecherche(c ?? ""));
  return mots.every((m) => textes.some((t) => t.includes(m)));
}
