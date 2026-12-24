import { describe, expect, it } from "vitest";
import type { Demande } from "@/lib/types";
import { periode, texteDemande } from "./demande";

const demande: Demande = {
  prestation: "Soirée d'été",
  date_debut: "2033-10-31",
  date_fin: "2033-11-01",
  responsable: "Zoé Lefèvre",
  fournisseur: "Loueur",
  contact: "Camille",
  rubriques: [
    {
      nom: "Structure › Poutres",
      articles: [
        {
          nom: "Poutre carrée",
          declinaison: "Longueur 1 m",
          code: "P-L100",
          url: "https://loueur.example/poutre/",
          quantite: 12,
        },
        { nom: "Élingue", declinaison: null, code: null, url: null, quantite: 1 },
      ],
    },
  ],
  libres: [
    { genre: "ecran", nom: "Écran de fond", quantite: 24 },
    { genre: "autre", nom: "Machine à effet", quantite: 2 },
  ],
  retirees: [{ nom: "Ancienne référence", quantite: 3 }],
  a_choisir: 4,
  illisibles: 0,
};

describe("texteDemande", () => {
  it("rédige le mail, sans rien de ce qui ne regarde que BPM", () => {
    expect(texteDemande(demande, " Gymnase de l'École ")).toBe(
      `Objet : Demande de devis location : Soirée d'été, du 31 octobre au 1er novembre 2033

Bonjour,

Pourriez-vous nous faire un devis pour la location du matériel ci-dessous ?

Prestation : Soirée d'été
Dates : du 31 octobre au 1er novembre 2033
Lieu : Gymnase de l'École
Responsable : Zoé Lefèvre

Structure › Poutres :
- 12 × Poutre carrée (Longueur 1 m, code P-L100)
  https://loueur.example/poutre/
- 1 × Élingue

À identifier ensemble :
Nous n'avons pas trouvé ces pièces dans votre catalogue : voici leur nom sur notre plan.
- 24 × Écran de fond (écran LED, en dalles de 50 × 50 cm)
- 2 × Machine à effet

Merci d'avance,
BPM`,
    );
  });

  it("se passe de lieu, de responsable, de dates et de lignes libres", () => {
    const texte = texteDemande(
      { ...demande, date_debut: null, date_fin: null, responsable: null, contact: null, libres: [] },
      "",
    );
    expect(texte).toContain("Objet : Demande de devis location : Soirée d'été\n");
    expect(texte).toContain("Dates : à préciser\n\nStructure");
    expect(texte).not.toMatch(/Lieu|Responsable|identifier|null|undefined/);
  });
});

describe("periode", () => {
  it.each([
    ["2033-10-31", "2033-10-31", "le 31 octobre 2033"],
    ["2033-12-31", "2034-01-01", "du 31 décembre 2033 au 1er janvier 2034"],
    ["2033-11-02", null, "à partir du 2 novembre 2033"],
    [null, "2033-11-02", "jusqu'au 2 novembre 2033"],
    [null, null, null],
  ])("%s → %s", (debut, fin, attendu) => expect(periode(debut, fin)).toBe(attendu));
});
