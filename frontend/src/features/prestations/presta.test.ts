import { describe, expect, it } from "vitest";
import { alloc } from "./allocFactice";
import { current, target } from "./presta";

describe("current / target", () => {
  const a = alloc(1, 10, { quantite: 3, quantite_sortie: 2, quantite_retournee: 1 });

  it("sortie : courant = quantite_sortie, objectif = quantite", () => {
    expect(current(a, "sortie")).toBe(2);
    expect(target(a, "sortie")).toBe(3);
  });

  it("retour : courant = quantite_retournee, objectif = quantite_sortie", () => {
    expect(current(a, "retour")).toBe(1);
    expect(target(a, "retour")).toBe(2);
  });
});
