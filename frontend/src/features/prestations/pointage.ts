import type { Allocation } from "@/lib/types";
import { allocsDe, indexDescendants, type Noeud } from "./arbrePresta";
import { codeExact } from "./filtrePresta";
import { current, target, type ChecklistSens } from "./presta";

/** Variation de quantité à appliquer à une allocation (un `presta_check` par delta). */
export interface Delta {
  alloc: Allocation;
  delta: number;
}

/** Ce que le dernier scan a donné : affiché sous la barre, et sur la ligne touchée. */
export interface RetourScan {
  texte: string;
  ok: boolean;
  /** Allocations comptées par ce scan. */
  ids: number[];
  /** Horodatage : deux scans de suite sur la même ligne la rallument. */
  t: number;
}

/** Complète chaque ligne jusqu'à son objectif. */
function completer(lignes: Allocation[], sens: ChecklistSens): Delta[] {
  const out: Delta[] = [];
  for (const l of lignes) {
    const reste = target(l, sens) - current(l, sens);
    if (reste > 0) out.push({ alloc: l, delta: reste });
  }
  return out;
}

/**
 * Effet d'un scan sur un code présent dans la prestation : +1 borné pour une
 * unité, complétion de la caisse et de son contenu pour un flight.
 * `null` si le code n'est pas une allocation de la prestation.
 */
export function deltasScan(
  allocs: Allocation[],
  code: string,
  sens: ChecklistSens,
): Delta[] | null {
  const match = codeExact(allocs, code);
  if (!match) return null;
  const descendants = indexDescendants(allocs)(match);
  if (descendants.length > 0) return completer([match, ...descendants], sens);
  return current(match, sens) < target(match, sens) ? [{ alloc: match, delta: 1 }] : [];
}

/**
 * Pointage d'une pile : +1 sur la première unité non pointée, −1 sur la
 * dernière unité pointée. `null` s'il n'y a rien à faire.
 */
export function deltaPile(
  unites: Allocation[],
  sens: ChecklistSens,
  pas: 1 | -1,
): Delta | null {
  if (pas === 1) {
    const u = unites.find((x) => current(x, sens) < target(x, sens));
    return u ? { alloc: u, delta: 1 } : null;
  }
  for (let i = unites.length - 1; i >= 0; i--) {
    if (current(unites[i], sens) > 0) return { alloc: unites[i], delta: -1 };
  }
  return null;
}

/** Complète (ou remet à zéro si `annuler`) la caisse et tout son sous-arbre. */
export function deltasFlight(noeud: Noeud, sens: ChecklistSens, annuler: boolean): Delta[] {
  const lignes = allocsDe(noeud);
  if (!annuler) return completer(lignes, sens);
  const out: Delta[] = [];
  for (const l of lignes) {
    const cur = current(l, sens);
    if (cur > 0) out.push({ alloc: l, delta: -cur });
  }
  return out;
}
