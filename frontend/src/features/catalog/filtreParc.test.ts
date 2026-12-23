import { describe, expect, it } from "vitest";
import type { Categorie, EquipmentListItem, Quantite } from "@/lib/types";
import { lireFournisseur, optionsFournisseur } from "./filtreFournisseur";
import { filtrerParc, lireCategorie, lireEtats, niveauxCategories } from "./filtreParc";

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
  externe: false,
  quantite: null,
  ...plus,
});
const quantite = (actuelle: number, plus: Partial<Quantite>): Quantite => ({
  actuelle,
  quantite_attendue: null,
  ecart: null,
  seuil_alerte: null,
  unite: null,
  stock_bas: false,
  ...plus,
});
const PARC = [
  eq(1, "RCF", { categorie_id: 1, statut_actuel: "En_Panne" }),
  eq(2, "Pont 2m", { categorie_id: 3 }),
  eq(3, "Pont 3m", { categorie_id: 3, externe: true, fournisseur_id: 9, fournisseur_nom: "Dushow" }),
  eq(4, "Plateau", { categorie_id: 4, statut_actuel: "En_Reparation" }),
  eq(5, "Barnier", { quantite: quantite(1, { seuil_alerte: 3, stock_bas: true }) }),
  eq(6, "Flight XLR", { categorie_id: 1, quantite: quantite(37, { quantite_attendue: 40, ecart: -3 }) }),
];
const ids = (l: EquipmentListItem[]) => l.map((e) => e.id);
const filtre = (f: Partial<Parameters<typeof filtrerParc>[2]>) =>
  ids(filtrerParc(PARC, CATS, { categorie: "toutes", etats: [], fournisseur: "tous", q: "", ...f }));

describe("filtres du Parc", () => {
  it("une catégorie couvre ses sous-catégories", () => {
    expect(filtre({ categorie: 2 })).toEqual([2, 3, 4]);
    expect(filtre({ categorie: 3 })).toEqual([2, 3]);
    expect(filtre({ categorie: "aucune" })).toEqual([5]);
  });

  it("un état se combine avec la catégorie", () => {
    expect(filtre({ etats: ["panne"] })).toEqual([1, 4]);
    expect(filtre({ etats: ["panne"], categorie: 2 })).toEqual([4]);
    expect(filtre({ etats: ["stock-bas"] })).toEqual([5]);
  });

  it("la recherche trouve aussi par catégorie parente", () => {
    expect(filtre({ q: "prolyte" })).toEqual([2, 3]);
    expect(filtre({ q: "structure plateau" })).toEqual([4]);
  });

  it("les états se cumulent", () => {
    expect(filtre({ etats: ["panne", "incomplet"] })).toEqual([]);
    expect(filtre({ etats: ["incomplet"] })).toEqual([6]);
    expect(filtre({ etats: ["archives", "incomplet"] })).toEqual([6]);
  });

  it("sans fournisseur, c'est à BPM", () => {
    expect(filtre({ fournisseur: "bpm" })).toEqual([1, 2, 4, 5, 6]);
    expect(filtre({ fournisseur: "9" })).toEqual([3]);
    expect(filtre({ fournisseur: "bpm", categorie: 3 })).toEqual([2]);
    expect(optionsFournisseur(PARC)).toEqual([
      { value: "bpm", label: "BPM" },
      { value: "9", label: "Dushow" },
    ]);
    expect(lireFournisseur(null, "bpm")).toBe("bpm");
    expect(lireFournisseur("tous", "bpm")).toBe("tous");
    expect(lireFournisseur("n'importe", "bpm")).toBe("bpm");
  });

  it("ouvrir une catégorie ajoute ses sous-catégories, sans bouger les autres", () => {
    const vue = (choisie: Parameters<typeof niveauxCategories>[3], restants = PARC) =>
      niveauxCategories(CATS, PARC, restants, choisie).map((n) => [
        n.ouverte,
        n.choix.map((c) => `${c.categorie.nom} ${c.nb}`),
      ]);
    expect(vue("toutes")).toEqual([[null, ["Structure 3", "Son 2"]]]);
    expect(vue(2)).toEqual([
      [2, ["Structure 3", "Son 2"]],
      [null, ["Prolyte 2", "Praticable 1"]],
    ]);
    expect(vue(3)).toEqual([
      [2, ["Structure 3", "Son 2"]],
      [3, ["Prolyte 2", "Praticable 1"]],
    ]);
    // Pas de sous-catégorie : rien à ajouter.
    expect(vue(1)).toEqual([[1, ["Structure 3", "Son 2"]]]);
    // Les nombres suivent les autres filtres, l'ordre reste celui du parc.
    expect(vue("toutes", [PARC[0]])).toEqual([[null, ["Structure 0", "Son 1"]]]);
  });

  it("ignore un paramètre d'URL inconnu", () => {
    expect(lireCategorie("abc")).toBe("toutes");
    expect(lireCategorie("12")).toBe(12);
    expect(lireEtats("standard,stock-bas,panne")).toEqual(["panne", "stock-bas"]);
    expect(lireEtats(null)).toEqual([]);
  });
});
