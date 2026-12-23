/** Filtre par fournisseur, commun au Parc et aux prestations : « tous », « bpm », ou l'id d'un
 *  loueur. Un matériel sans fournisseur est à BPM. */
export const TOUS = "tous";
export const BPM = "bpm";

export interface Fourni {
  /** Null = matériel BPM. */
  fournisseur_id?: number | null;
  fournisseur_nom?: string | null;
}

export function lireFournisseur(v: string | null, defaut: string): string {
  return v !== null && (v === TOUS || v === BPM || /^\d+$/.test(v)) ? v : defaut;
}

export const chezFournisseur = (e: Fourni, choisi: string) =>
  choisi === TOUS || (e.fournisseur_id == null ? BPM : String(e.fournisseur_id)) === choisi;

/** Ceux qui ont du matériel ici : BPM d'abord, puis les loueurs par ordre alphabétique. */
export function optionsFournisseur(items: Fourni[]): { value: string; label: string }[] {
  const noms = new Map<string, string>();
  for (const e of items) {
    if (e.fournisseur_id != null) noms.set(String(e.fournisseur_id), e.fournisseur_nom ?? "Loueur");
  }
  return [
    ...(items.some((e) => e.fournisseur_id == null) ? [{ value: BPM, label: "BPM" }] : []),
    ...[...noms]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr")),
  ];
}
