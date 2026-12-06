import { describe, expect, it } from "vitest";
import { alloc } from "./allocFactice";
import { arbrePresta } from "./arbrePresta";
import { deltaPile, deltasFlight, deltasScan } from "./pointage";

describe("deltasScan", () => {
  it("unité : +1", () => {
    const a = alloc(1, 1);
    expect(deltasScan([a], "bc-1", "sortie")).toEqual([{ alloc: a, delta: 1 }]);
  });
  it("code absent : null", () => {
    expect(deltasScan([alloc(1, 1)], "zzz", "sortie")).toBeNull();
  });
  it("déjà au max : rien", () => {
    expect(deltasScan([alloc(1, 1, { quantite_sortie: 1 })], "BC-1", "sortie")).toEqual([]);
  });
  it("flight : complète la caisse et le contenu", () => {
    const f = alloc(1, 100);
    const c1 = alloc(2, 2, { equipment_contenant_id: 100 });
    const c2 = alloc(3, 3, { equipment_contenant_id: 100, quantite: 4, quantite_sortie: 1 });
    const r = deltasScan([f, c1, c2], "BC-100", "sortie");
    expect(r?.map((d) => [d.alloc.id, d.delta])).toEqual([[1, 1], [2, 1], [3, 3]]);
  });
  it("retour : objectif = quantite_sortie", () => {
    const a = alloc(1, 1, { quantite: 3, quantite_sortie: 1 });
    expect(deltasScan([a], "BC-1", "retour")).toEqual([{ alloc: a, delta: 1 }]);
    const b = alloc(2, 2, { quantite_sortie: 1, quantite_retournee: 1 });
    expect(deltasScan([b], "BC-2", "retour")).toEqual([]);
  });
});

describe("deltaPile", () => {
  const u = () => [
    alloc(1, 1, { quantite_sortie: 1 }),
    alloc(2, 2),
    alloc(3, 3),
  ];
  it("+1 : première non pointée", () => {
    const unites = u();
    expect(deltaPile(unites, "sortie", 1)).toEqual({ alloc: unites[1], delta: 1 });
  });
  it("-1 : dernière pointée", () => {
    const unites = u();
    unites[2].quantite_sortie = 1;
    expect(deltaPile(unites, "sortie", -1)).toEqual({ alloc: unites[2], delta: -1 });
  });
  it("bords : tout pointé / rien pointé", () => {
    const tout = u().map((x) => ({ ...x, quantite_sortie: 1 }));
    expect(deltaPile(tout, "sortie", 1)).toBeNull();
    const rien = u().map((x) => ({ ...x, quantite_sortie: 0 }));
    expect(deltaPile(rien, "sortie", -1)).toBeNull();
  });
  it("retour : +1 jusqu'à quantite_sortie", () => {
    const unites = [alloc(1, 1, { quantite_sortie: 1 }), alloc(2, 2)];
    expect(deltaPile(unites, "retour", 1)).toEqual({ alloc: unites[0], delta: 1 });
  });
});

describe("deltasFlight", () => {
  const noeud = () => {
    const [f] = arbrePresta([
      alloc(1, 100, { quantite_sortie: 1 }),
      alloc(2, 2, { equipment_contenant_id: 100 }),
      alloc(3, 3, { equipment_contenant_id: 100, quantite_sortie: 1 }),
    ]);
    return f;
  };
  it("compléter", () => {
    expect(deltasFlight(noeud(), "sortie", false).map((d) => [d.alloc.id, d.delta])).toEqual([[2, 1]]);
  });
  it("annuler", () => {
    expect(deltasFlight(noeud(), "sortie", true).map((d) => [d.alloc.id, d.delta]).sort()).toEqual([
      [1, -1],
      [3, -1],
    ]);
  });
});
