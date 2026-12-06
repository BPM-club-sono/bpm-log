import { describe, expect, it } from "vitest";
import type { Allocation } from "@/lib/types";
import { alloc } from "./allocFactice";
import { allocsDe, arbrePresta, cleNoeud, indexDescendants, progression } from "./arbrePresta";

const kara = (id: number, extra: Partial<Allocation> = {}) =>
  alloc(id, id, {
    equipment_nom: `Kara ${id}`,
    equipment_modele_id: 7,
    equipment_modele_nom: "Kara",
    ...extra,
  });

describe("arbrePresta", () => {
  it("pile dès 2 unités, ligne si une seule", () => {
    const deux = arbrePresta([kara(1), kara(2)]);
    expect(deux).toHaveLength(1);
    expect(deux[0].kind).toBe("pile");
    const une = arbrePresta([kara(1)]);
    expect(une[0].kind).toBe("ligne");
  });

  it("sépare matériel BPM et loué d'un même modèle, et deux loueurs", () => {
    const noeuds = arbrePresta([
      kara(1),
      kara(2),
      kara(3, { equipment_externe: true, fournisseur_id: 1 }),
      kara(4, { equipment_externe: true, fournisseur_id: 1 }),
      kara(5, { equipment_externe: true, fournisseur_id: 2 }),
      kara(6, { equipment_externe: true, fournisseur_id: 2 }),
    ]);
    expect(noeuds.map((n) => n.kind)).toEqual(["pile", "pile", "pile"]);
    expect(new Set(noeuds.map(cleNoeud)).size).toBe(3);
  });

  it("un BPM + un loué du même modèle restent deux lignes", () => {
    const noeuds = arbrePresta([kara(1), kara(2, { equipment_externe: true, fournisseur_id: 1 })]);
    expect(noeuds.map((n) => n.kind)).toEqual(["ligne", "ligne"]);
  });

  it("ne met jamais en pile les quantités > 1 ni les unités sans modèle", () => {
    const noeuds = arbrePresta([
      kara(1, { quantite: 5 }),
      kara(2, { quantite: 5 }),
      alloc(3, 3),
      alloc(4, 4),
    ]);
    expect(noeuds.every((n) => n.kind === "ligne")).toBe(true);
  });

  it("récursion : pile dans un flight, flight dans un flight", () => {
    const noeuds = arbrePresta([
      alloc(1, 100, { equipment_nom: "Flight A" }),
      alloc(2, 101, { equipment_nom: "Flight B", equipment_contenant_id: 100 }),
      kara(3, { equipment_contenant_id: 101 }),
      kara(4, { equipment_contenant_id: 101 }),
    ]);
    expect(noeuds).toHaveLength(1);
    const a = noeuds[0];
    expect(a.kind).toBe("flight");
    if (a.kind !== "flight") return;
    expect(a.enfants[0].kind).toBe("flight");
    const b = a.enfants[0];
    if (b.kind !== "flight") return;
    expect(b.enfants[0].kind).toBe("pile");
    expect(cleNoeud(b.enfants[0])).toBe("pile-7-bpm-101");
  });

  it("même modèle à la racine et dans un flight = deux piles", () => {
    const noeuds = arbrePresta([
      kara(1),
      kara(2),
      alloc(10, 100, { equipment_nom: "Flight" }),
      kara(3, { equipment_contenant_id: 100 }),
      kara(4, { equipment_contenant_id: 100 }),
    ]);
    const piles = noeuds.flatMap((n) =>
      n.kind === "pile" ? [n] : n.kind === "flight" ? n.enfants.filter((e) => e.kind === "pile") : [],
    );
    expect(piles).toHaveLength(2);
    expect(new Set(piles.map(cleNoeud)).size).toBe(2);
  });

  it("un enfant dont le contenant est absent remonte en racine", () => {
    const noeuds = arbrePresta([alloc(1, 1, { equipment_contenant_id: 999 })]);
    expect(noeuds).toEqual([{ kind: "ligne", alloc: expect.objectContaining({ id: 1 }) }]);
  });

  it("survit à un cycle sans boucler", () => {
    const noeuds = arbrePresta([
      alloc(1, 1, { equipment_contenant_id: 2 }),
      alloc(2, 2, { equipment_contenant_id: 1 }),
      alloc(3, 3),
    ]);
    expect(noeuds).toHaveLength(1);
  });

  it("tri numérique des unités et des nœuds", () => {
    const [pile] = arbrePresta([kara(10), kara(2), kara(1)]);
    if (pile.kind !== "pile") throw new Error("pile attendue");
    expect(pile.unites.map((u) => u.equipment_nom)).toEqual(["Kara 1", "Kara 2", "Kara 10"]);
    const noeuds = arbrePresta([alloc(1, 1, { equipment_nom: "Câble 10" }), alloc(2, 2, { equipment_nom: "Câble 2" })]);
    expect(noeuds.map((n) => (n.kind === "ligne" ? n.alloc.equipment_nom : ""))).toEqual([
      "Câble 2",
      "Câble 10",
    ]);
  });

  it("allocsDe et progression", () => {
    const noeuds = arbrePresta([
      alloc(1, 100, { equipment_nom: "Flight", quantite_sortie: 1 }),
      alloc(2, 2, { equipment_contenant_id: 100, quantite_sortie: 1 }),
      alloc(3, 3, { equipment_contenant_id: 100 }),
    ]);
    const f = noeuds[0];
    expect(allocsDe(f).map((a) => a.id).sort()).toEqual([1, 2, 3]);
    expect(progression(f, "sortie")).toEqual({ fait: 1, total: 2 });
    const [pile] = arbrePresta([kara(1, { quantite_sortie: 1 }), kara(2)]);
    expect(progression(pile, "sortie")).toEqual({ fait: 1, total: 2 });
  });

  it("progression en retour : objectif = quantite_sortie", () => {
    const [pile] = arbrePresta([
      kara(1, { quantite_sortie: 1, quantite_retournee: 1 }),
      kara(2, { quantite_sortie: 1 }),
    ]);
    expect(progression(pile, "retour")).toEqual({ fait: 1, total: 2 });
  });

  it("cleNoeud : ligne et flight", () => {
    const [l] = arbrePresta([alloc(5, 5)]);
    expect(cleNoeud(l)).toBe("ligne-5");
    const [f] = arbrePresta([alloc(1, 100), alloc(2, 2, { equipment_contenant_id: 100 })]);
    expect(cleNoeud(f)).toBe("flight-1");
  });
});

describe("indexDescendants", () => {
  const ids = (l: Allocation[]) => l.map((a) => a.id).sort((x, y) => x - y);

  it("liste plate : aucun descendant", () => {
    const a = alloc(1, 10);
    expect(indexDescendants([a, alloc(2, 20)])(a)).toEqual([]);
  });

  it("flight imbriqué : petits-enfants inclus, sous-flight limité à son contenu", () => {
    const root = alloc(1, 10);
    const sub = alloc(2, 20, { equipment_contenant_id: 10 });
    const leaf = alloc(3, 30, { equipment_contenant_id: 20 });
    const desc = indexDescendants([root, sub, leaf]);
    expect(ids(desc(root))).toEqual([2, 3]);
    expect(ids(desc(sub))).toEqual([3]);
  });

  it("contenant absent : les enfants n'ont pas de descendants", () => {
    const a = alloc(2, 20, { equipment_contenant_id: 10 });
    expect(indexDescendants([a, alloc(3, 30, { equipment_contenant_id: 10 })])(a)).toEqual([]);
  });
});
