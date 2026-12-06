/** Nom affiché dans les listes : le nom court s'il existe, sinon le nom complet
 *  (la liste le coupe en CSS). Aucune dérivation : les fiches gardent le nom complet. */
export const nomAffiche = (x: { nom: string; nom_court?: string | null }): string =>
  x.nom_court ?? x.nom;
