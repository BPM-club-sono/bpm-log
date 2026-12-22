import { db, type SyncItemType } from "./db";
import type { Quantite } from "./types";

/** Les deux derniers sont les noms d'avant la fusion, encore possibles dans une file. */
const COMPTAGES: SyncItemType[] = ["quantite_delta", "vrac_delta", "conso_delta"];

/** Somme des mouvements saisis sur ce téléphone que le serveur n'a pas encore.
 *  Ceux qu'il a refusés n'en font pas partie : ils attendent sur la page des conflits. */
export async function deltaEnAttente(equipmentId: number): Promise<number> {
  const file = await db.sync_queue
    .where("synced_at")
    .equals("")
    .filter(
      (i) =>
        COMPTAGES.includes(i.type) &&
        i.last_error === null &&
        i.payload.equipment_id === equipmentId,
    )
    .toArray();
  return file.reduce((total, i) => total + Number(i.payload.delta), 0);
}

/** La même quantité, `delta` plus tard. */
export function ajouter<Q extends Quantite>(q: Q, delta: number): Q {
  const actuelle = q.actuelle + delta;
  return {
    ...q,
    actuelle,
    ecart: q.quantite_attendue === null ? null : actuelle - q.quantite_attendue,
    stock_bas: q.seuil_alerte !== null && actuelle <= q.seuil_alerte,
  };
}

/** « 40 attendus, il en manque 3 ». */
export function texteEcart(q: Quantite): string | null {
  if (q.quantite_attendue === null || q.ecart === null) return null;
  const attendu = `${q.quantite_attendue} attendu${q.quantite_attendue > 1 ? "s" : ""}`;
  if (q.ecart < 0) return `${attendu}, il en manque ${-q.ecart}`;
  if (q.ecart > 0) return `${attendu}, ${q.ecart} en trop`;
  return `${attendu}, le compte y est`;
}

/** Saisie du comptage. Tout est du texte : un champ vide veut dire « sans objet », pas zéro. */
export interface SaisieQuantite {
  depart: string;
  attendue: string;
  seuil: string;
  unite: string;
}

export const QUANTITE_VIDE: SaisieQuantite = { depart: "", attendue: "", seuil: "", unite: "" };

const nombre = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.floor(Number(v)) || 0));

/** Corps attendu par l'API (création et modification). */
export function versApi(q: SaisieQuantite) {
  return {
    depart: nombre(q.depart) ?? 0,
    quantite_attendue: nombre(q.attendue),
    seuil_alerte: nombre(q.seuil),
    unite: q.unite.trim() || null,
  };
}
