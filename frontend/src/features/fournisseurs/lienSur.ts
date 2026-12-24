/** Une adresse venue d'un site extérieur ne devient un lien qu'en https. */
export function lienSur(url: string): string | undefined {
  return url.startsWith("https://") ? url : undefined;
}
