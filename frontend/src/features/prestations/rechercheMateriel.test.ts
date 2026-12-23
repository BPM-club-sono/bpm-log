import { describe, expect, it } from "vitest";
import type { Categorie, EquipmentListItem, ModeleDispo } from "@/lib/types";
import { dansCategorie, grouper } from "@/features/materiel/categories";
import { alloc } from "./allocFactice";
import { arbrePresta } from "./arbrePresta";
import {
  categorieNoeud,
  chercherParc,
  lignesParc,
  partager,
} from "./rechercheMateriel";

const cat = (id: number, nom: string, parent_id: number | null = null) =>
  ({ id, nom, parent_id }) as Categorie;
const cats = [cat(1, "Son"), cat(2, "Lights"), cat(3, "Lyres", 2)];

const modele = (id: number, nom: string, x: Partial<ModeleDispo> = {}) =>
  ({ modele_id: id, nom, marque: null, categorie_id: null, fournisseur_id: null, ...x }) as ModeleDispo;
const fiche = (id: number, nom: string, x: Partial<EquipmentListItem> = {}) =>
  ({ id, nom, barcode_uid: `BPM-${id}`, categorie_id: null, ...x }) as EquipmentListItem;

const ids = (l: { equipment_id: number }[]) => l.map((a) => a.equipment_id);

describe("partager", () => {
  const seule = alloc(1, 1, { equipment_modele_id: 7 });
  const caisse = alloc(2, 2);
  const rangee = alloc(3, 3, { equipment_modele_id: 8, equipment_contenant_id: 2 });
  const ancre = new Set([1, 2, 3]);

  it("un modèle seulement dans un flight reste proposé par le parc", () => {
    expect([...partager([seule, caisse, rangee], ancre).clesPrevues]).toEqual(["7:bpm"]);
  });
  it("l'unité ajoutée depuis le parc ne saute pas dans la liste du haut", () => {
    const ajoutee = alloc(4, 4, { equipment_modele_id: 8 });
    expect(ids(partager([seule, caisse, rangee, ajoutee], ancre).prevus)).toEqual([1, 2, 3]);
  });
  it("l'unité ajoutée par le + d'une ligne du haut y est comptée", () => {
    const ajoutee = alloc(4, 4, { equipment_modele_id: 7 });
    expect(ids(partager([seule, ajoutee], ancre).prevus)).toEqual([1, 4]);
  });
  it("le contenu d'un flight ajouté depuis le parc non plus", () => {
    const flight = alloc(5, 5);
    const dedans = alloc(6, 6, { equipment_modele_id: 7, equipment_contenant_id: 5 });
    expect(ids(partager([seule, flight, dedans], ancre).prevus)).toEqual([1]);
  });
});

describe("chercherParc", () => {
  const fiches = [
    fiche(10, "Lyre #1", { modele_id: 7 }),
    fiche(11, "Caisse micros", { est_contenant: true }),
  ];
  const lignes = lignesParc([modele(7, "Beam 230", { categorie_id: 3 }), modele(8, "SM58")], fiches);
  const noms = (q: string) => chercherParc(lignes, fiches, cats, q).map((l) => l.nom);

  it("une unité avec modèle n'a pas de ligne à elle", () => {
    expect(noms("")).toEqual(["Beam 230", "Caisse micros", "SM58"]);
  });
  it("trouve un modèle par le code d'une unité et par sa catégorie", () => {
    expect(noms("bpm-10")).toEqual(["Beam 230"]);
    expect(noms("lights")).toEqual(["Beam 230"]);
  });
});

describe("catégories", () => {
  it("groupe par racine, « Sans catégorie » à la fin, aucun titre s'il n'y a qu'un groupe", () => {
    expect(grouper([null, 1, 3], cats, (x) => x).map((g) => [g.nom, g.items])).toEqual([
      ["Lights", [3]],
      ["Son", [1]],
      ["Sans catégorie", [null]],
    ]);
    expect(grouper([1], cats, (x) => x)[0].nom).toBeNull();
  });
  it("un flight sans catégorie va avec le gros de son contenu", () => {
    const [flight] = arbrePresta([
      alloc(1, 1),
      alloc(2, 2, { equipment_contenant_id: 1, equipment_categorie_id: 1 }),
      alloc(3, 3, { equipment_contenant_id: 1, equipment_categorie_id: 3 }),
      alloc(4, 4, { equipment_contenant_id: 1, equipment_categorie_id: 3 }),
    ]);
    expect(categorieNoeud(flight, cats)).toBe(2);
  });
  it("une catégorie couvre ses sous-catégories", () => {
    expect([1, 2, 3, null].filter(dansCategorie(cats, 2))).toEqual([2, 3]);
  });
});
