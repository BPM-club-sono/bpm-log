import { describe, expect, it } from "vitest";
import type { LignePlan, ReferencePlan } from "@/lib/types";
import { estPartagee, etatsPieces, type ObjetScene } from "./etats";

const ligne = (extra: Partial<LignePlan>) =>
  ({
    genre: "pont",
    nom: "A",
    bpm: 0,
    loue: 0,
    a_louer: 0,
    ignore: false,
    reference: null,
    ...extra,
  }) as LignePlan;
const objets = (n: number, extra: Partial<ObjetScene> = {}): ObjetScene[] =>
  Array.from({ length: n }, (_, i) => ({
    uuid: String(i),
    genre: "pont",
    nom: "A",
    quantite: 1,
    boite: false,
    ...extra,
  }));
const reference = { retiree: false } as ReferencePlan;

describe("etatsPieces", () => {
  it("compte autant de pièces de chaque état que la répartition", () => {
    const l = ligne({ bpm: 1, loue: 1, a_louer: 1 });
    expect(etatsPieces([l], objets(3))).toEqual(["bpm", "fournisseur", "choisir"]);
    expect(etatsPieces([{ ...l, reference }], objets(3))).toEqual([
      "bpm",
      "fournisseur",
      "fournisseur",
    ]);
    const retiree = { ...l, reference: { ...reference, retiree: true } };
    expect(etatsPieces([retiree], objets(3))[2]).toBe("choisir");
  });

  it("compte un écran en dalles, et dit « à choisir » s'il est à cheval ou illisible", () => {
    const l = ligne({ genre: "ecran", bpm: 6, a_louer: 2 });
    const ecran = (quantite: number) => objets(1, { genre: "ecran", quantite })[0];
    expect(etatsPieces([l], [ecran(4), ecran(4), ecran(0)])).toEqual(["bpm", "choisir", "choisir"]);
  });

  it("met à part le son, les types ignorés et ce que la liste ne connaît pas", () => {
    const lignes = [ligne({ genre: "son" }), ligne({ ignore: true, a_louer: 1 })];
    const lus = [
      ...objets(1, { genre: "son" }),
      ...objets(1),
      ...objets(1, { genre: "decor", nom: "Géométrie" }),
    ];
    expect(etatsPieces(lignes, lus)).toEqual(["indicatif", "indicatif", "decor"]);
  });

  it("sait quand un type vient de plusieurs endroits", () => {
    expect(estPartagee(ligne({ bpm: 2, a_louer: 1 }))).toBe(true);
    expect(estPartagee(ligne({ loue: 1, a_louer: 1, reference }))).toBe(false);
    expect(estPartagee(ligne({ bpm: 2, a_louer: 1, ignore: true }))).toBe(false);
  });
});
