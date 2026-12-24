import { describe, expect, it } from "vitest";
import { lienSur } from "./lienSur";

describe("lienSur", () => {
  it("n'ouvre qu'en https", () => {
    expect(lienSur("https://exemple.example/produit/")).toBe("https://exemple.example/produit/");
    expect(lienSur("http://exemple.example/")).toBeUndefined();
    expect(lienSur("javascript:alert(1)")).toBeUndefined();
  });
});
