import { describe, expect, it } from "vitest";
import { verifierCodeSortie, type DepsCode } from "./codeSortie";

function deps(over: Partial<DepsCode> = {}): DepsCode {
  return {
    enLigne: () => true,
    parCodeBarres: async () => null,
    dansMiroir: async () => null,
    tailleMiroir: async () => 0,
    ...over,
  };
}

describe("verifierCodeSortie", () => {
  it("en ligne, code connu", async () => {
    const v = await verifierCodeSortie("X", deps({ parCodeBarres: async () => ({ nom: "Lyre" }) }));
    expect(v).toEqual({ kind: "connu", nom: "Lyre" });
  });
  it("en ligne, 404 : inconnu même si le miroir est vide", async () => {
    expect(await verifierCodeSortie("X", deps())).toEqual({ kind: "inconnu" });
  });
  it("en ligne mais réseau en erreur : repli sur le miroir", async () => {
    const boom = async () => {
      throw new TypeError("fail");
    };
    expect(
      await verifierCodeSortie(
        "X",
        deps({ parCodeBarres: boom, dansMiroir: async () => ({ nom: "Pied" }) }),
      ),
    ).toEqual({ kind: "connu", nom: "Pied" });
    expect(
      await verifierCodeSortie("X", deps({ parCodeBarres: boom, tailleMiroir: async () => 5 })),
    ).toEqual({ kind: "inconnu" });
  });
  it("hors ligne : miroir trouvé / absent plein / vide", async () => {
    const off = { enLigne: () => false, parCodeBarres: async () => ({ nom: "jamais" }) };
    expect(
      await verifierCodeSortie("X", deps({ ...off, dansMiroir: async () => ({ nom: "A" }) })),
    ).toEqual({ kind: "connu", nom: "A" });
    expect(await verifierCodeSortie("X", deps({ ...off, tailleMiroir: async () => 3 }))).toEqual({
      kind: "inconnu",
    });
    expect(await verifierCodeSortie("X", deps(off))).toEqual({ kind: "indetermine" });
  });
});
