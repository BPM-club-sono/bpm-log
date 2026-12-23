import type { Allocation } from "@/lib/types";
import { current, target, type ChecklistSens } from "./presta";

/**
 * Arbre d'affichage d'une prestation : une seule règle de regroupement pour
 * tous les écrans (détail, pointage, clôture). Pur, sans React.
 */
export type Noeud =
  | { kind: "ligne"; alloc: Allocation }
  | {
      kind: "pile";
      cle: string;
      modeleId: number;
      nom: string;
      /** Nom court du modèle (listes) ; `nom` reste le libellé complet. */
      nomCourt: string | null;
      marque: string | null;
      fournisseurId: number | null;
      fournisseurNom: string | null;
      fournisseurCode: string | null;
      unites: Allocation[];
    }
  | { kind: "flight"; alloc: Allocation; enfants: Noeud[] };

/** Garde-fou de profondeur, calé sur le backend (`_DEPTH_GUARD`). */
const DEPTH_GUARD = 32;

const comparer = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

const libelleAlloc = (a: Allocation) => a.equipment_nom ?? a.equipment_barcode ?? "";

/** Clé de tri. Une unité seule se range au nom de son modèle, comme la pile qu'elle
 *  devient à deux : ajouter ou retirer une unité ne fait pas sauter la ligne. */
function libelleNoeud(n: Noeud): string {
  if (n.kind === "pile") return n.nomCourt ?? n.nom;
  const a = n.alloc;
  if (n.kind === "ligne" && a.quantite === 1 && a.equipment_modele_id != null) {
    return a.equipment_modele_nom_court ?? a.equipment_modele_nom ?? libelleAlloc(a);
  }
  return libelleAlloc(a);
}

/** Loueur d'une allocation : « bpm » pour le matériel interne, sinon le fournisseur. */
function loueurDe(a: Allocation): string {
  if (!a.equipment_externe) return "bpm";
  return a.fournisseur_id != null ? `f${a.fournisseur_id}` : "ext";
}

export function arbrePresta(allocations: Allocation[]): Noeud[] {
  const parEquip = new Map<number, Allocation>();
  for (const a of allocations) parEquip.set(a.equipment_id, a);

  const enfantsDe = new Map<number, Allocation[]>();
  const racines: Allocation[] = [];
  for (const a of allocations) {
    const cid = a.equipment_contenant_id;
    if (cid == null || !parEquip.has(cid)) {
      racines.push(a); // contenant absent → l'allocation remonte en racine
    } else {
      const arr = enfantsDe.get(cid) ?? [];
      arr.push(a);
      enfantsDe.set(cid, arr);
    }
  }

  function construire(
    niveau: Allocation[],
    contenantId: number | null,
    vus: Set<number>,
    profondeur: number,
  ): Noeud[] {
    const flights: Noeud[] = [];
    const feuilles: Allocation[] = [];
    for (const a of niveau) {
      const enfants =
        profondeur < DEPTH_GUARD
          ? (enfantsDe.get(a.equipment_id) ?? []).filter((e) => !vus.has(e.equipment_id))
          : [];
      if (enfants.length === 0) {
        feuilles.push(a);
        continue;
      }
      const vusEnfants = new Set(vus);
      vusEnfants.add(a.equipment_id);
      flights.push({
        kind: "flight",
        alloc: a,
        enfants: construire(enfants, a.equipment_id, vusEnfants, profondeur + 1),
      });
    }

    // Regroupement par (modèle, loueur) des unités sans enfant.
    const groupes = new Map<string, Allocation[]>();
    const lignes: Noeud[] = [];
    for (const a of feuilles) {
      if (a.quantite === 1 && a.equipment_modele_id != null) {
        const k = `${a.equipment_modele_id}|${loueurDe(a)}`;
        const arr = groupes.get(k) ?? [];
        arr.push(a);
        groupes.set(k, arr);
      } else {
        lignes.push({ kind: "ligne", alloc: a });
      }
    }
    const piles: Noeud[] = [];
    for (const unites of groupes.values()) {
      if (unites.length < 2) {
        lignes.push({ kind: "ligne", alloc: unites[0] });
        continue;
      }
      const premiere = unites[0];
      const modeleId = premiere.equipment_modele_id as number;
      piles.push({
        kind: "pile",
        cle: `pile-${modeleId}-${loueurDe(premiere)}-${contenantId ?? "racine"}`,
        modeleId,
        nom: premiere.equipment_modele_nom ?? "Modèle",
        nomCourt: premiere.equipment_modele_nom_court ?? null,
        marque: premiere.equipment_modele_marque ?? null,
        fournisseurId: premiere.equipment_externe ? (premiere.fournisseur_id ?? null) : null,
        fournisseurNom: premiere.equipment_externe ? (premiere.fournisseur_nom ?? null) : null,
        fournisseurCode: premiere.equipment_externe ? (premiere.fournisseur_code ?? null) : null,
        unites: [...unites].sort((x, y) => comparer(libelleAlloc(x), libelleAlloc(y))),
      });
    }

    return [...flights, ...piles, ...lignes].sort((x, y) =>
      comparer(libelleNoeud(x), libelleNoeud(y)),
    );
  }

  return construire(racines, null, new Set(), 0);
}

/** Toutes les allocations du nœud (flight : lui + tout son sous-arbre). */
export function allocsDe(noeud: Noeud): Allocation[] {
  if (noeud.kind === "ligne") return [noeud.alloc];
  if (noeud.kind === "pile") return noeud.unites;
  return [noeud.alloc, ...noeud.enfants.flatMap(allocsDe)];
}

/**
 * Descendants transitifs (hors elle-même) d'une allocation, calculés sur
 * l'arbre commun : l'index est construit une fois, la fonction rendue est O(1).
 */
export function indexDescendants(allocations: Allocation[]): (a: Allocation) => Allocation[] {
  const parEquip = new Map<number, Allocation[]>();
  const parcourir = (noeuds: Noeud[]) => {
    for (const n of noeuds) {
      if (n.kind !== "flight") continue;
      parEquip.set(n.alloc.equipment_id, n.enfants.flatMap(allocsDe));
      parcourir(n.enfants);
    }
  };
  parcourir(arbrePresta(allocations));
  return (a) => parEquip.get(a.equipment_id) ?? [];
}

/**
 * Avancement en unités pointées (une allocation est faite si `current >= target`).
 * Un flight se mesure sur ses articles, sans la caisse elle-même.
 */
export function progression(
  noeud: Noeud,
  sens: ChecklistSens,
): { fait: number; total: number } {
  const liste = noeud.kind === "flight" ? noeud.enfants.flatMap(allocsDe) : allocsDe(noeud);
  return {
    fait: liste.filter((a) => current(a, sens) >= target(a, sens)).length,
    total: liste.length,
  };
}

/** Clé React stable. */
export function cleNoeud(noeud: Noeud): string {
  if (noeud.kind === "flight") return `flight-${noeud.alloc.id}`;
  if (noeud.kind === "pile") return noeud.cle;
  return `ligne-${noeud.alloc.id}`;
}
