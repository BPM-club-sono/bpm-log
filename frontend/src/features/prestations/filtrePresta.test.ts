import { describe, expect, it } from "vitest";
import { codeExact, filtrerPresta } from "./filtrePresta";
import { alloc } from "./allocFactice";

const jeu = () => [
  alloc(1, 1, { equipment_nom: "Console", equipment_modele_nom: "Régie" }),
  alloc(2, 2, { equipment_nom: "Kara 1", equipment_externe: true, fournisseur_id: 5, fournisseur_nom: "Sonolux" }),
  alloc(3, 3, { equipment_nom: "Kara 2", equipment_externe: true, fournisseur_id: 6, fournisseur_nom: "Alpha" }),
];

describe("filtrerPresta", () => {
  it("filtre par chip", () => {
    expect(filtrerPresta(jeu(), { fournisseur: "bpm", q: "" }).visibles.map((a) => a.id)).toEqual([1]);
    expect(filtrerPresta(jeu(), { fournisseur: "5", q: "" }).visibles.map((a) => a.id)).toEqual([2]);
    expect(filtrerPresta(jeu(), { fournisseur: "tous", q: "" }).visibles).toHaveLength(3);
  });

  it("recherche sans accents ni casse, sur modèle et loueur", () => {
    expect(filtrerPresta(jeu(), { fournisseur: "tous", q: "regie" }).visibles.map((a) => a.id)).toEqual([1]);
    expect(filtrerPresta(jeu(), { fournisseur: "tous", q: "SONOLUX" }).visibles.map((a) => a.id)).toEqual([2]);
  });

  it("garde le flight si un enfant correspond et le force ouvert", () => {
    const allocs = [
      alloc(1, 100, { equipment_nom: "Flight" }),
      alloc(2, 2, { equipment_nom: "Kara", equipment_contenant_id: 100 }),
      alloc(3, 3, { equipment_nom: "Câble", equipment_contenant_id: 100 }),
    ];
    const r = filtrerPresta(allocs, { fournisseur: "tous", q: "kara" });
    expect(r.visibles.map((a) => a.id)).toEqual([1, 2]);
    expect([...r.ouvertsForces]).toEqual([1]);
  });

  it("un flight qui correspond garde tout son contenu, sans forcer", () => {
    const allocs = [
      alloc(1, 100, { equipment_nom: "Flight Kara" }),
      alloc(2, 2, { equipment_nom: "Truc", equipment_contenant_id: 100 }),
    ];
    const r = filtrerPresta(allocs, { fournisseur: "tous", q: "kara" });
    expect(r.visibles.map((a) => a.id)).toEqual([1, 2]);
    expect(r.ouvertsForces.size).toBe(0);
  });

  it("q vide : pas de filtre texte", () => {
    const r = filtrerPresta(jeu(), { fournisseur: "tous", q: "  " });
    expect(r.visibles).toHaveLength(3);
    expect(r.ouvertsForces.size).toBe(0);
  });
});

describe("codeExact", () => {
  it("trouve par code normalisé", () => {
    expect(codeExact(jeu(), " bc-2 ")?.id).toBe(2);
    expect(codeExact(jeu(), "inconnu")).toBeNull();
    expect(codeExact(jeu(), "")).toBeNull();
  });
});
