import { describe, expect, it } from "vitest";
import type { Categorie, EquipmentListItem, ModeleDispo } from "@/lib/types";
import type { FiltresMateriel } from "@/features/materiel/filtres";
import { alloc } from "./allocFactice";
import { arbrePresta } from "./arbrePresta";
import { filtrerPresta } from "./filtrePresta";
import {
  categoriesDe,
  filtrerLignes,
  gardePresta,
  photographier,
  type EtatParc,
  type EtatPresta,
} from "./filtresMateriel";
import { lignesParc } from "./rechercheMateriel";

const cat = (id: number, nom: string, parent_id: number | null = null) =>
  ({ id, nom, parent_id }) as Categorie;
const CATS = [cat(1, "Son"), cat(2, "Lights"), cat(3, "Lyres", 2)];
const AUCUN = { categorie: "toutes", etats: [], fournisseur: "tous" } as const;

describe("filtres de la liste d'une prestation", () => {
  // Un flight sans catégorie : deux lyres et un micro dedans. À côté, un micro loué.
  const allocs = [
    alloc(1, 1, { equipment_nom: "Flight" }),
    alloc(2, 2, { equipment_nom: "Lyre 1", equipment_categorie_id: 3, equipment_contenant_id: 1, quantite_sortie: 1 }),
    alloc(3, 3, { equipment_nom: "Lyre 2", equipment_categorie_id: 3, equipment_contenant_id: 1 }),
    alloc(4, 4, { equipment_nom: "Micro", equipment_categorie_id: 1, equipment_contenant_id: 1 }),
    alloc(5, 5, { equipment_nom: "Micro loué", equipment_categorie_id: 1, equipment_externe: true, fournisseur_id: 9 }),
  ];
  const categorieDe = categoriesDe(arbrePresta(allocs), CATS);
  const filtrer = (f: Partial<FiltresMateriel<EtatPresta>>, q = "") =>
    filtrerPresta(allocs, {
      fournisseur: "tous",
      q,
      garde: gardePresta({ ...AUCUN, etats: [], ...f }, CATS, categorieDe),
    });
  const trouves = (f: Partial<FiltresMateriel<EtatPresta>>, q?: string) =>
    filtrer(f, q).trouves.map((a) => a.id);

  it("un flight sans catégorie suit le gros de son contenu", () => {
    expect(trouves({ categorie: 2 })).toEqual([1, 2, 3]);
  });

  it("le flight qui porte un résultat reste visible et s'ouvre, sans être compté", () => {
    const r = filtrer({ categorie: 1 });
    expect(r.visibles.map((a) => a.id)).toEqual([1, 4, 5]);
    expect(r.trouves.map((a) => a.id)).toEqual([4, 5]);
    expect([...r.ouvertsForces]).toEqual([1]);
  });

  it("catégorie, état, fournisseur et recherche se cumulent", () => {
    expect(trouves({ etats: ["dehors"] })).toEqual([2]);
    expect(trouves({ etats: ["a-sortir"], categorie: 3 })).toEqual([3]);
    expect(trouves({ fournisseur: "9" })).toEqual([5]);
    expect(trouves({ fournisseur: "bpm", categorie: 1 })).toEqual([4]);
    expect(trouves({ fournisseur: "bpm" }, "micro")).toEqual([4]);
  });
});

describe("filtres du parc, depuis une prestation", () => {
  const modele = (id: number, dispo: number, fournisseur_id: number | null = null) =>
    ({ modele_id: id, nom: `M${id}`, marque: null, categorie_id: 3, fournisseur_id, dispo }) as ModeleDispo;
  const fiche = (id: number, x: Partial<EquipmentListItem> = {}) =>
    ({
      id,
      nom: `F${id}`,
      barcode_uid: `BPM-${id}`,
      categorie_id: null,
      statut_actuel: "Fonctionnel",
      externe: false,
      quantite: null,
      ...x,
    }) as EquipmentListItem;
  const lignes = lignesParc(
    [modele(1, 2), modele(2, 0), modele(3, 1, 9)],
    [fiche(10), fiche(11, { statut_actuel: "En_Panne" }), fiche(12)],
  );
  const photo = photographier(lignes, [
    alloc(1, 12),
    alloc(2, 20, { equipment_modele_id: 1 }),
  ]);
  const noms = (f: Partial<FiltresMateriel<EtatParc>>) =>
    filtrerLignes(lignes, { ...AUCUN, etats: [], ...f }, CATS, photo).map((l) => l.nom);

  it("disponible : une unité libre, ni en panne ni déjà prise ici", () => {
    expect(noms({ etats: ["dispo"] })).toEqual(["F10", "M1", "M3"]);
  });
  it("déjà prévu ou pas", () => {
    expect(noms({ etats: ["present"] })).toEqual(["F12", "M1"]);
    expect(noms({ etats: ["absent", "dispo"] })).toEqual(["F10", "M3"]);
  });
  it("fournisseur et catégorie", () => {
    expect(noms({ fournisseur: "9" })).toEqual(["M3"]);
    expect(noms({ categorie: 2, fournisseur: "bpm" })).toEqual(["M1", "M2"]);
    expect(noms({ categorie: "aucune" })).toEqual(["F10", "F11", "F12"]);
  });
});
