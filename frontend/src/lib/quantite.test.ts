import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type SyncItemType } from "./db";
import { ajouter, deltaEnAttente, texteEcart, versApi } from "./quantite";
import type { Quantite } from "./types";

const q = (actuelle: number, plus: Partial<Quantite> = {}): Quantite => ({
  actuelle,
  quantite_attendue: null,
  ecart: null,
  seuil_alerte: null,
  unite: null,
  stock_bas: false,
  ...plus,
});

describe("quantité", () => {
  beforeEach(() => db.sync_queue.clear());

  it("suit l'écart et le stock bas à chaque mouvement", () => {
    const cables = ajouter(q(38, { quantite_attendue: 40, ecart: -2 }), -1);
    expect([cables.actuelle, cables.ecart]).toEqual([37, -3]);
    expect(ajouter(q(6, { seuil_alerte: 5 }), -1).stock_bas).toBe(true);
    expect(ajouter(q(5, { seuil_alerte: 5, stock_bas: true }), 1).stock_bas).toBe(false);
    // Sans réglage, rien à signaler, même à zéro.
    expect(ajouter(q(1), -1)).toEqual(q(0));
  });

  it("dit l'écart en toutes lettres", () => {
    expect(texteEcart(q(3))).toBeNull();
    expect(texteEcart(q(37, { quantite_attendue: 40, ecart: -3 }))).toBe(
      "40 attendus, il en manque 3",
    );
    expect(texteEcart(q(2, { quantite_attendue: 1, ecart: 1 }))).toBe("1 attendu, 1 en trop");
    expect(texteEcart(q(0, { quantite_attendue: 0, ecart: 0 }))).toBe("0 attendu, le compte y est");
  });

  it("un champ vide veut dire « sans objet », pas zéro", () => {
    expect(versApi({ depart: "", attendue: "", seuil: "0", unite: "  " })).toEqual({
      depart: 0,
      quantite_attendue: null,
      seuil_alerte: 0,
      unite: null,
    });
    expect(versApi({ depart: "12.7", attendue: "-4", seuil: "", unite: " câbles " })).toEqual({
      depart: 12,
      quantite_attendue: 0,
      seuil_alerte: null,
      unite: "câbles",
    });
  });

  it("n'additionne que les mouvements encore à envoyer de ce matériel", async () => {
    const item = (type: SyncItemType, equipment_id: number, delta: number, erreur?: string) => ({
      uuid_client: crypto.randomUUID(),
      type,
      payload: { equipment_id, delta },
      offline_created_at: new Date().toISOString(),
      retry_count: 0,
      last_error: erreur ?? null,
      synced_at: "",
    });
    await db.sync_queue.bulkAdd([
      item("quantite_delta", 1, -2),
      item("vrac_delta", 1, 5),
      item("quantite_delta", 1, 100, "refusé"),
      item("quantite_delta", 2, 7),
      item("log_scan", 1, 9),
    ]);
    expect(await deltaEnAttente(1)).toBe(3);
  });
});
