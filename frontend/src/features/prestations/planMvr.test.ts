import { describe, expect, it } from "vitest";
import type { LignePlan } from "@/lib/types";
import { bilanPlan, etatsLigne, grouperPlan, resumeEcart } from "./planMvr";

const ligne = (extra: Partial<LignePlan>): LignePlan => ({
  genre: "pont",
  nom: "H30D-200",
  objets: 4,
  prevu: 4,
  illisibles: 0,
  ignore: false,
  memorise: false,
  modele_id: 1,
  modele_nom: "H30D-L200",
  deja: 0,
  a_ajouter: 0,
  manquant: 0,
  en_trop: 0,
  loueurs: [],
  ...extra,
});
const libelles = (extra: Partial<LignePlan>) => etatsLigne(ligne(extra)).map((e) => e.label);

describe("etatsLigne", () => {
  it("dit ce qu'on ajoute et ce qui manque, ensemble", () => {
    expect(libelles({ a_ajouter: 3, manquant: 1 })).toEqual(["3 à ajouter", "1 manquant"]);
  });
  it("dit quand tout est là", () => {
    expect(libelles({ deja: 4 })).toEqual(["Dans la prestation"]);
  });
  it("distingue inconnu, ignoré et indicatif", () => {
    expect(libelles({ modele_id: null })).toEqual(["À associer"]);
    expect(libelles({ modele_id: null, ignore: true })).toEqual(["Ignoré"]);
    expect(libelles({ genre: "son", modele_id: null })).toEqual(["Indicatif"]);
  });
  it("ne dit pas complet un écran dont on ignore la taille", () => {
    expect(libelles({ genre: "ecran", prevu: 0, illisibles: 1 })).toEqual([]);
  });
});

describe("bilanPlan", () => {
  it("laisse de côté le son et l'ignoré", () => {
    expect(
      bilanPlan([
        ligne({ deja: 1, a_ajouter: 2, manquant: 1 }),
        ligne({ modele_id: null, prevu: 3 }),
        ligne({ modele_id: null, prevu: 9, ignore: true }),
        ligne({ genre: "son", modele_id: null, prevu: 6 }),
      ]),
    ).toEqual({ prevu: 7, deja: 1, aAjouter: 2, manquant: 1, aAssocier: 3 });
  });
});

it("grouperPlan garde l'ordre de l'API", () => {
  const groupes = grouperPlan([
    ligne({}),
    ligne({ genre: "ecran", nom: "Mur LED" }),
    ligne({ nom: "M29S-L100" }),
  ]);
  expect(groupes.map((g) => [g.titre, g.lignes.length])).toEqual([
    ["Ponts", 2],
    ["Écrans", 1],
  ]);
});

it("resumeEcart ne cite que ce qui change", () => {
  const e = { genre: "pont" as const, nom: "H30D-200", ajoutes: 2, retires: 0, deplaces: 1 };
  expect(resumeEcart(e)).toBe("2 ajoutés, 1 déplacé");
});
