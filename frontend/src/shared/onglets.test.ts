import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ongletActif } from "./onglets";

describe("ongletActif", () => {
  it("garde l'onglet du domaine allumé sur ses écrans profonds", () => {
    expect(ongletActif("/")?.label).toBe("Accueil");
    expect(ongletActif("/prestations/12")?.label).toBe("Prestations");
    expect(ongletActif("/modeles/3")?.label).toBe("Parc");
    expect(ongletActif("/fournisseurs")?.label).toBe("Parc");
    expect(ongletActif("/pannes")?.label).toBe("Pannes");
  });

  it("range chaque écran de l'app dans un onglet", () => {
    const routeur = readFileSync("src/app/AppRouter.tsx", "utf8");
    const chemins = [...routeur.matchAll(/path: "([^"]+)"/g)]
      .map((m) => m[1].replace(/:id/g, "1"))
      .filter((c) => c !== "/login" && c !== "/auth/callback");
    expect(chemins.length).toBeGreaterThan(15);
    expect(chemins.filter((c) => !ongletActif(c))).toEqual([]);
  });
});
