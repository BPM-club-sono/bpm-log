import { describe, expect, it } from "vitest";
import { cleModele, empiler } from "./piles";

describe("empiler", () => {
  it("une pile par modèle et loueur, à la place de sa première unité ; le reste à part", () => {
    const u = (nom: string, modele_id: number | null, fournisseur_id: number | null = null) => ({
      nom,
      modele_id,
      fournisseur_id,
    });
    const piles = empiler(
      [u("Kara 1", 1), u("Flight", null), u("Kara loc", 1, 9), u("Kara 2", 1), u("Caisse", null)],
      (x) => (x.modele_id === null ? null : cleModele({ ...x, modele_id: x.modele_id })),
    );
    expect(piles.map((p) => [p.cle, p.items.map((x) => x.nom)])).toEqual([
      ["1:bpm", ["Kara 1", "Kara 2"]],
      [null, ["Flight"]],
      ["1:9", ["Kara loc"]],
      [null, ["Caisse"]],
    ]);
  });
});
