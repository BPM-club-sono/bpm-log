import { describe, expect, it } from "vitest";
import { libelleDispo, titreMoins, titrePlus } from "./modeleLabels";

describe("ModeleSearch libellés", () => {
  it("rien d'alloué : dispo sur total", () => {
    expect(libelleDispo({ alloues: 0, dispo: 6, total: 8 })).toBe("6 dispo sur 8");
  });
  it("alloué : dans la presta et dispo en plus", () => {
    expect(libelleDispo({ alloues: 10, dispo: 0, total: 10 })).toBe(
      "10 dans la presta · 0 dispo en plus",
    );
  });
  it("titres des boutons", () => {
    expect(titreMoins({ retirables: 0 })).toBe("Rien à retirer");
    expect(titreMoins({ retirables: 2 })).toContain("Retirer");
    expect(titrePlus({ dispo: 0 })).toContain("Plus d'unité disponible");
  });
});
