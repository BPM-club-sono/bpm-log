import { describe, expect, it } from "vitest";
import type { LignePlan, ReferencePlan } from "@/lib/types";
import {
  avecBpm,
  bilanPlan,
  destinations,
  grouperPlan,
  optionsParLoueur,
  prochainAChoisir,
  resumeEcart,
} from "./planMvr";

const ref = (extra: Partial<ReferencePlan> = {}): ReferencePlan => ({
  fournisseur_id: 1,
  fournisseur_nom: "Impact",
  article_id: 1,
  article_nom: "A",
  marque: null,
  declinaison_id: null,
  declinaison_code: null,
  declinaison_libelle: null,
  url: null,
  rubrique: null,
  confiance: "sur",
  motif: "code",
  retiree: false,
  ...extra,
});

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
  bpm: 0,
  bpm_max: 0,
  bpm_parc: 0,
  deja: 0,
  a_ajouter: 0,
  loue: 0,
  a_louer: 0,
  en_trop: 0,
  loueurs: [],
  repartition_manuelle: false,
  repartition_perimee: false,
  reference: null,
  reference_choisie: false,
  propositions: [],
  a_choisir: false,
  ...extra,
});
const libelles = (extra: Partial<LignePlan>) => destinations(ligne(extra)).map((e) => e.label);

describe("destinations", () => {
  it("dit ce qui vient de BPM, ce qui se loue et ce qui reste à choisir", () => {
    expect(libelles({ bpm: 2, a_louer: 2, reference: ref() })).toEqual(["2 BPM", "2 Impact"]);
    expect(libelles({ bpm: 3, a_louer: 1 })).toEqual(["3 BPM", "1 à choisir"]);
    expect(libelles({ loue: 4 })).toEqual(["4 déjà loués"]);
  });
  it("distingue ignoré et indicatif, et signale une référence retirée", () => {
    expect(libelles({ ignore: true })).toEqual(["Ignoré"]);
    expect(libelles({ genre: "son" })).toEqual(["Indicatif"]);
    expect(libelles({ a_louer: 1, reference: ref({ retiree: true }) })).toContain("Retirée");
  });
  it("ne dit rien d'un écran dont on ignore la taille", () => {
    expect(libelles({ genre: "ecran", prevu: 0, illisibles: 1 })).toEqual([]);
  });
});

it("bilanPlan additionne par loueur et laisse de côté le son et l'ignoré", () => {
  expect(
    bilanPlan([
      ligne({ bpm: 3, a_ajouter: 2, a_louer: 1, reference: ref() }),
      ligne({ a_louer: 2, reference: ref() }),
      ligne({ a_louer: 3, loue: 1 }),
      ligne({ a_louer: 9, ignore: true }),
      ligne({ genre: "son", prevu: 6 }),
    ]),
  ).toEqual({
    prevu: 12,
    bpm: 3,
    aAjouter: 2,
    loue: 1,
    aChoisir: 3,
    loueurs: [{ id: 1, nom: "Impact", n: 3 }],
  });
});

it("prochainAChoisir suit la liste puis repart du haut", () => {
  const lignes = [
    ligne({ nom: "a", a_choisir: true }),
    ligne({ nom: "b", a_choisir: true }),
    ligne({ nom: "c" }),
    ligne({ nom: "d", a_choisir: true }),
  ];
  expect(prochainAChoisir(lignes, "pont b")).toBe("pont d");
  expect(prochainAChoisir(lignes, "pont d")).toBe("pont a");
  expect(prochainAChoisir([ligne({ nom: "a", a_choisir: true })], "pont a")).toBeNull();
});

it("optionsParLoueur ajoute la référence retenue hors propositions", () => {
  const groupes = optionsParLoueur(
    ligne({
      propositions: [
        ref(),
        ref({ fournisseur_id: 2, fournisseur_nom: "B" }),
        ref({ article_id: 2 }),
      ],
      reference: ref({ fournisseur_id: 2, fournisseur_nom: "B", article_id: null }),
    }),
  );
  expect(groupes.map((g) => [g.nom, g.options.map((o) => o.article_id)])).toEqual([
    ["B", [null, 1]],
    ["Impact", [1, 2]],
  ]);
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

it("une référence retirée compte dans « à choisir », pas chez le loueur", () => {
  const l = ligne({ a_louer: 2, reference: ref({ retiree: true }) });
  expect(destinations(l).map((e) => e.label)).toEqual(["2 à choisir", "Retirée"]);
  expect(bilanPlan([l])).toMatchObject({ aChoisir: 2, loueurs: [] });
  expect(avecBpm(l, 0).a_choisir).toBe(true);
});
