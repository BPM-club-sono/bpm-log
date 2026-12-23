import { describe, expect, it } from "vitest";
import type { Categorie, EquipmentListItem } from "@/lib/types";
import { filtrerParc, lireCategorie, lireEtat, pucesCategories } from "./filtreParc";

const cat = (id: number, nom: string, parent_id: number | null): Categorie => ({
  id,
  nom,
  description: null,
  parent_id,
  chemin: null,
});
const CATS = [
  cat(1, "Son", null),
  cat(2, "Structure", null),
  cat(3, "Prolyte", 2),
  cat(4, "Praticable", 2),
  cat(5, "Vide", null),
];

const eq = (id: number, nom: string, plus: Partial<EquipmentListItem> = {}): EquipmentListItem => ({
  id,
  barcode_uid: `BPM-00000${id}`,
  nom,
  categorie_id: null,
  categorie_nom: null,
  emplacement_id: null,
  emplacement_nom: null,
  statut_actuel: "Fonctionnel",
  photo_url: null,
  type: "standard",
  externe: false,
  vrac: null,
  conso: null,
  ...plus,
});
const PARC = [
  eq(1, "RCF", { categorie_id: 1, statut_actuel: "En_Panne" }),
  eq(2, "Pont 2m", { categorie_id: 3 }),
  eq(3, "Pont 3m", { categorie_id: 3, externe: true }),
  eq(4, "Plateau", { categorie_id: 4, statut_actuel: "En_Reparation" }),
  eq(5, "Barnier", { conso: { stock_actuel: 1, seuil_alerte: 3, unite: "rouleau", en_alerte: true } }),
];
const ids = (l: EquipmentListItem[]) => l.map((e) => e.id);
const filtre = (f: Partial<Parameters<typeof filtrerParc>[2]>) =>
  ids(filtrerParc(PARC, CATS, { categorie: "toutes", etat: null, q: "", ...f }));

describe("filtres du Parc", () => {
  it("une catégorie couvre ses sous-catégories", () => {
    expect(filtre({ categorie: 2 })).toEqual([2, 3, 4]);
    expect(filtre({ categorie: 3 })).toEqual([2, 3]);
    expect(filtre({ categorie: "aucune" })).toEqual([5]);
  });

  it("un état se combine avec la catégorie", () => {
    expect(filtre({ etat: "panne" })).toEqual([1, 4]);
    expect(filtre({ etat: "panne", categorie: 2 })).toEqual([4]);
    expect(filtre({ etat: "loue" })).toEqual([3]);
    expect(filtre({ etat: "stock-bas" })).toEqual([5]);
  });

  it("la recherche trouve aussi par catégorie parente", () => {
    expect(filtre({ q: "prolyte" })).toEqual([2, 3]);
    expect(filtre({ q: "structure plateau" })).toEqual([4]);
  });

  it("montre les racines fournies d'abord, puis ce qui affine le choix", () => {
    const noms = (choisie: Parameters<typeof pucesCategories>[2]) => {
      const { lignee, choix } = pucesCategories(CATS, PARC, choisie);
      return [lignee.map((c) => c.nom), choix.map((c) => c.nom)];
    };
    expect(noms("toutes")).toEqual([[], ["Structure", "Son"]]);
    expect(noms(2)).toEqual([["Structure"], ["Prolyte", "Praticable"]]);
    // Sans sous-catégorie : on propose les voisines, pas une impasse.
    expect(noms(3)).toEqual([["Structure", "Prolyte"], ["Praticable"]]);
    expect(noms(1)).toEqual([["Son"], []]);
  });

  it("ignore un paramètre d'URL inconnu", () => {
    expect(lireCategorie("abc")).toBe("toutes");
    expect(lireCategorie("12")).toBe(12);
    expect(lireEtat("standard")).toBeNull();
  });
});
