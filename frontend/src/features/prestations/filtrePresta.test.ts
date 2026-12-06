import { describe, expect, it } from "vitest";
import { codeExact, filtrerPresta, fournisseurChips, optionsFiltre } from "./filtrePresta";
import { alloc } from "./allocFactice";

const jeu = () => [
  alloc(1, 1, { equipment_nom: "Console", equipment_modele_nom: "Régie" }),
  alloc(2, 2, { equipment_nom: "Kara 1", equipment_externe: true, fournisseur_id: 5, fournisseur_nom: "Sonolux" }),
  alloc(3, 3, { equipment_nom: "Kara 2", equipment_externe: true, fournisseur_id: 6, fournisseur_nom: "Alpha" }),
];

describe("optionsFiltre", () => {
  it("Tous, BPM, puis loueurs triés", () => {
    expect(optionsFiltre(jeu())).toEqual([
      { valeur: "tous", libelle: "Tous" },
      { valeur: "interne", libelle: "Matériel BPM" },
      { valeur: "6", libelle: "Alpha" },
      { valeur: "5", libelle: "Sonolux" },
    ]);
  });
  it("pas de « Matériel BPM » s'il n'y en a pas", () => {
    expect(optionsFiltre([jeu()[1]]).map((o) => o.valeur)).toEqual(["tous", "5"]);
  });
});

describe("filtrerPresta", () => {
  it("filtre par chip", () => {
    expect(filtrerPresta(jeu(), { filtre: "interne", q: "" }).visibles.map((a) => a.id)).toEqual([1]);
    expect(filtrerPresta(jeu(), { filtre: "5", q: "" }).visibles.map((a) => a.id)).toEqual([2]);
    expect(filtrerPresta(jeu(), { filtre: "tous", q: "" }).visibles).toHaveLength(3);
  });

  it("recherche sans accents ni casse, sur modèle et loueur", () => {
    expect(filtrerPresta(jeu(), { filtre: "tous", q: "regie" }).visibles.map((a) => a.id)).toEqual([1]);
    expect(filtrerPresta(jeu(), { filtre: "tous", q: "SONOLUX" }).visibles.map((a) => a.id)).toEqual([2]);
  });

  it("garde le flight si un enfant correspond et le force ouvert", () => {
    const allocs = [
      alloc(1, 100, { equipment_nom: "Flight" }),
      alloc(2, 2, { equipment_nom: "Kara", equipment_contenant_id: 100 }),
      alloc(3, 3, { equipment_nom: "Câble", equipment_contenant_id: 100 }),
    ];
    const r = filtrerPresta(allocs, { filtre: "tous", q: "kara" });
    expect(r.visibles.map((a) => a.id)).toEqual([1, 2]);
    expect([...r.ouvertsForces]).toEqual([1]);
  });

  it("un flight qui correspond garde tout son contenu, sans forcer", () => {
    const allocs = [
      alloc(1, 100, { equipment_nom: "Flight Kara" }),
      alloc(2, 2, { equipment_nom: "Truc", equipment_contenant_id: 100 }),
    ];
    const r = filtrerPresta(allocs, { filtre: "tous", q: "kara" });
    expect(r.visibles.map((a) => a.id)).toEqual([1, 2]);
    expect(r.ouvertsForces.size).toBe(0);
  });

  it("q vide : pas de filtre texte", () => {
    const r = filtrerPresta(jeu(), { filtre: "tous", q: "  " });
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

describe("fournisseurChips", () => {
  const externe = (id: number, fid: number, fnom: string | null) =>
    alloc(id, id * 10, {
      equipment_externe: true,
      fournisseur_id: fid,
      fournisseur_nom: fnom,
    });

  it("ignore le matériel BPM (non externe)", () => {
    const chips = fournisseurChips([alloc(1, 10), externe(2, 5, "Trocadéro")]);
    expect(chips).toEqual([{ id: 5, nom: "Trocadéro" }]);
  });

  it("dédoublonne par fournisseur_id et trie par nom", () => {
    const chips = fournisseurChips([
      externe(1, 7, "SoundLight"),
      externe(2, 5, "Trocadéro"),
      externe(3, 5, "Trocadéro"),
    ]);
    expect(chips).toEqual([
      { id: 7, nom: "SoundLight" },
      { id: 5, nom: "Trocadéro" },
    ]);
  });

  it("repli « Location » quand le nom manque", () => {
    const chips = fournisseurChips([externe(1, 9, null)]);
    expect(chips).toEqual([{ id: 9, nom: "Location" }]);
  });

  it("ignore un externe sans fournisseur_id", () => {
    const chips = fournisseurChips([
      alloc(1, 10, { equipment_externe: true, fournisseur_id: null }),
    ]);
    expect(chips).toEqual([]);
  });
});

