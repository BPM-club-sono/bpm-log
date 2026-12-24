import type { Demande, GenreObjetPlan } from "@/lib/types";

// Ce que lit le loueur : il ne connaît ni Vectorworks ni BPM Log.

export const INTRO =
  "Pourriez-vous nous faire un devis pour la location du matériel ci-dessous ?";
export const FIN = "Merci d'avance,\nBPM";
export const TITRE_LIBRES = "À identifier ensemble";
export const PRECISION_LIBRES =
  "Nous n'avons pas trouvé ces pièces dans votre catalogue : voici leur nom sur notre plan.";

const NATURES: Partial<Record<GenreObjetPlan, string>> = {
  pont: "structure",
  projecteur: "projecteur",
  // Un écran se compte en dalles : sans le dire, la quantité se lirait en écrans.
  ecran: "écran LED, en dalles de 50 × 50 cm",
  praticable: "praticable",
};

export const nature = (genre: GenreObjetPlan) => NATURES[genre] ?? null;

function jour(iso: string, annee: boolean): string {
  const [a, m, j] = iso.split("-").map(Number);
  const texte = new Date(a, m - 1, j).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: annee ? "numeric" : undefined,
  });
  return texte.replace(/^1 /, "1er ");
}

/** « du 31 octobre au 1er novembre 2033 » ; null sans aucune date. */
export function periode(debut: string | null, fin: string | null): string | null {
  if (debut && fin && debut !== fin) {
    return `du ${jour(debut, debut.slice(0, 4) !== fin.slice(0, 4))} au ${jour(fin, true)}`;
  }
  if (debut) return `${fin ? "le" : "à partir du"} ${jour(debut, true)}`;
  return fin ? `jusqu'au ${jour(fin, true)}` : null;
}

export function objet(d: Demande): string {
  const dates = periode(d.date_debut, d.date_fin);
  return `Demande de devis location : ${d.prestation}${dates ? `, ${dates}` : ""}`;
}

/** Les informations de la prestation ; un champ vide ne laisse pas de ligne. Les dates,
 *  elles, sont indispensables à un devis : leur absence se dit. */
export function entete(d: Demande, lieu: string): [string, string][] {
  const champs: [string, string | null][] = [
    ["Prestation", d.prestation],
    ["Dates", periode(d.date_debut, d.date_fin) ?? "à préciser"],
    ["Lieu", lieu.trim() || null],
    ["Responsable", d.responsable],
  ];
  return champs.filter((c): c is [string, string] => c[1] !== null);
}

/** Le texte à coller dans un mail. */
export function texteDemande(d: Demande, lieu: string): string {
  const blocs = [
    `Objet : ${objet(d)}`,
    "Bonjour,",
    INTRO,
    entete(d, lieu)
      .map(([nom, valeur]) => `${nom} : ${valeur}`)
      .join("\n"),
    ...d.rubriques.map((r) =>
      [
        `${r.nom} :`,
        ...r.articles.map((a) => {
          const detail = [a.declinaison, a.code && `code ${a.code}`].filter(Boolean).join(", ");
          const ligne = `- ${a.quantite} × ${a.nom}${detail ? ` (${detail})` : ""}`;
          return a.url ? `${ligne}\n  ${a.url}` : ligne;
        }),
      ].join("\n"),
    ),
  ];
  if (d.libres.length > 0) {
    blocs.push(
      [
        `${TITRE_LIBRES} :`,
        PRECISION_LIBRES,
        ...d.libres.map((l) => {
          const n = nature(l.genre);
          return `- ${l.quantite} × ${l.nom}${n ? ` (${n})` : ""}`;
        }),
      ].join("\n"),
    );
  }
  blocs.push(FIN);
  return blocs.join("\n\n");
}
