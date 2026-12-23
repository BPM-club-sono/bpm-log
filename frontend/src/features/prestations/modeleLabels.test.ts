import { describe, expect, it } from "vitest";
import { libelleDispo } from "./modeleLabels";

describe("libelleDispo", () => {
  it("rien d'alloué : dispo sur total", () => {
    expect(libelleDispo({ alloues: 0, dispo: 6, total: 8 })).toBe("6 dispo sur 8");
  });
  it("alloué : ce qu'on peut encore ajouter", () => {
    expect(libelleDispo({ alloues: 10, dispo: 0, total: 10 })).toBe("0 dispo en plus");
  });
});
