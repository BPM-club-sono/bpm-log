import { describe, expect, it } from "vitest";
import type { Allocation } from "@/lib/types";
import { etapeSuivante, resumesEtapes } from "./etapes";

const alloc = (a: Partial<Allocation>): Allocation => ({
  id: 1,
  presta_id: 1,
  equipment_id: 1,
  quantite: 1,
  quantite_sortie: 0,
  quantite_retournee: 0,
  statut: "Planifie",
  equipment_nom: "Micro",
  equipment_barcode: "BPM-1",
  ...a,
});

describe("etapeSuivante", () => {
  it("suit le pointage, de la liste vide à la clôture", () => {
    expect(etapeSuivante([], "Externe")).toBe("materiel");
    expect(etapeSuivante([alloc({})], "Externe")).toBe("sortie");
    expect(etapeSuivante([alloc({ quantite_sortie: 1 })], "Externe")).toBe("retour");
    expect(
      etapeSuivante([alloc({ quantite_sortie: 1, quantite_retournee: 1 })], "Externe"),
    ).toBe("cloture");
  });

  it("ne renvoie pas à la sortie une fois le retour commencé", () => {
    const allocs = [
      alloc({ quantite: 2, quantite_sortie: 1, quantite_retournee: 1 }),
      alloc({ id: 2, quantite_sortie: 1 }),
    ];
    expect(etapeSuivante(allocs, "Externe")).toBe("retour");
  });

  it("interne sans location : rien à pointer, on peut clôturer", () => {
    expect(etapeSuivante([alloc({})], "Interne")).toBe("cloture");
  });
});

describe("resumesEtapes", () => {
  it("donne des comptes réels", () => {
    const r = resumesEtapes(
      [
        alloc({ quantite: 12, quantite_sortie: 8, quantite_retournee: 3 }),
        alloc({ id: 2, equipment_statut: "HS" as Allocation["equipment_statut"] }),
        alloc({ id: 3, equipment_externe: true }),
      ],
      "Externe",
      false,
    );
    expect(r.materiel).toContain("14 objets");
    expect(r.sortie).toBe("8 sur 14, 1 location à recevoir");
    expect(r.retour).toBe("3 sur 8");
    expect(r.cloture).toBe("5 objets encore dehors");
  });

  it("prestation vide", () => {
    const r = resumesEtapes([], "Externe", false);
    expect(r.materiel).toBe("Aucun matériel");
    expect(r.retour).toBe("Rien à pointer");
  });
});
