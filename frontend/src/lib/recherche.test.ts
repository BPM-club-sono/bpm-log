import { describe, expect, it } from "vitest";
import { correspond, normaliserRecherche } from "./recherche";

describe("normaliserRecherche", () => {
  it("retire accents, casse, ligatures, ×, espaces multiples", () => {
    expect(normaliserRecherche("  ÉÈêë àâ îï ôû ùç  ŒUVRE Æ  1 × 3 ")).toBe(
      "eeee aa ii ou uc oeuvre ae 1 x 3",
    );
  });
});

describe("correspond", () => {
  const nom = "Adaptateur PC16 mâle / 1 × Powercon 3 m";
  it("ignore accents, casse et ordre des mots", () => {
    expect(correspond("adaptateur pc16 male", nom)).toBe(true);
    expect(correspond("pc16 MALE adaptateur", nom)).toBe(true);
    expect(correspond("1 x powercon", nom)).toBe(true);
    expect(correspond("MÂLE", "male")).toBe(true);
  });
  it("chaque mot peut venir d'un champ différent", () => {
    expect(correspond("neutrik pc16", nom, "Néutrik")).toBe(true);
  });
  it("un mot absent exclut", () => {
    expect(correspond("pc16 femelle", nom)).toBe(false);
  });
  it("requête vide ou blanche = tout correspond ; champs nuls tolérés", () => {
    expect(correspond("", nom)).toBe(true);
    expect(correspond("   ", null)).toBe(true);
    expect(correspond("a", null, undefined)).toBe(false);
  });
});
