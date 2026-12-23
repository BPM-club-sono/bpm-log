import { describe, expect, it } from "vitest";
import { chezFournisseur, lireFournisseur, optionsFournisseur } from "./filtreFournisseur";

const loue = (fournisseur_id: number, fournisseur_nom: string | null) => ({
  fournisseur_id,
  fournisseur_nom,
});

describe("filtre par fournisseur", () => {
  it("BPM d'abord s'il y en a, puis chaque loueur une fois, par nom", () => {
    const loues = [loue(7, "Trocadéro"), loue(5, "Alpha"), loue(7, "Trocadéro")];
    expect(optionsFournisseur([...loues, {}]).map((o) => o.label)).toEqual([
      "BPM",
      "Alpha",
      "Trocadéro",
    ]);
    expect(optionsFournisseur(loues).map((o) => o.value)).toEqual(["5", "7"]);
  });
  it("un vieux cache sans nom garde un libellé", () => {
    expect(optionsFournisseur([loue(9, null)])).toEqual([{ value: "9", label: "Loueur" }]);
  });
  it("sans fournisseur, c'est à BPM", () => {
    expect(chezFournisseur({}, "bpm")).toBe(true);
    expect(chezFournisseur(loue(9, "X"), "bpm")).toBe(false);
    expect(chezFournisseur(loue(9, "X"), "9")).toBe(true);
    expect(chezFournisseur(loue(9, "X"), "tous")).toBe(true);
  });
  it("une valeur d'URL inconnue rend le choix d'office", () => {
    expect(lireFournisseur(null, "bpm")).toBe("bpm");
    expect(lireFournisseur("tous", "bpm")).toBe("tous");
    expect(lireFournisseur("n'importe", "bpm")).toBe("bpm");
  });
});
