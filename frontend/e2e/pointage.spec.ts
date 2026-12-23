import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";

interface AllocationApi {
  equipment_id: number;
  quantite_sortie: number;
}

async function creerPresta(api: APIRequestContext): Promise<{ id: number }> {
  const res = await api.post("prestations", {
    data: { nom: `Pointage ${randomUUID().slice(0, 8)}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number };
}

async function allouer(api: APIRequestContext, prestaId: number, equipmentId: number) {
  const res = await api.post(`prestations/${prestaId}/allocations`, {
    data: { equipment_id: equipmentId },
  });
  expect(res.status()).toBe(201);
}

async function quantiteSortie(
  api: APIRequestContext,
  prestaId: number,
  equipmentId: number,
): Promise<number | undefined> {
  const res = await api.get(`prestations/${prestaId}`);
  const { allocations } = (await res.json()) as { allocations: AllocationApi[] };
  return allocations.find((a) => a.equipment_id === equipmentId)?.quantite_sortie;
}

/** Matériel loué, avec un modèle accentué et en majuscules. */
async function creerLoue(api: APIRequestContext, nom: string, modele: string, extra = {}) {
  const m = await creerModele(api, modele);
  const eq = await creerEquipement(api, nom, {
    externe: true,
    fournisseur_nom: `Loueur ${randomUUID().slice(0, 6)}`,
    modele_id: m.id,
    ...extra,
  });
  return { eq, modele: m.nom };
}

test("réception : chercher par modèle sans accent, pointer, compteur", async ({ page, api }) => {
  const a = await creerLoue(api, "Adapt", "Adaptateur PC16 Mâle");
  const b = await creerLoue(api, "Cable", "Câble XLR");
  const presta = await creerPresta(api);
  await allouer(api, presta.id, a.eq.id);
  await allouer(api, presta.id, b.eq.id);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });
  await expect(page.getByText("2 unités à pointer")).toBeVisible();

  await barre.fill(a.modele.toLowerCase().replace("â", "a"));
  await expect(page.getByText(a.eq.nom, { exact: true })).toBeVisible();
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();

  // Entrée sur du texte avec résultat : rien n'est pointé, le filtre reste.
  await barre.press("Enter");
  await expect(barre).not.toHaveValue("");
  await expect(page.getByText("0/1 reçu")).toBeVisible();

  await page.getByRole("button", { name: "Pointer un", exact: true }).click();
  await expect(page.getByText("1/1 reçu")).toBeVisible();
  await expect.poll(() => quantiteSortie(api, presta.id, a.eq.id)).toBe(1);
  // Le compteur reste calculé sur toute la liste.
  await expect(page.getByText("2 unités à pointer")).toBeHidden();
  await expect(page.getByText("1 unité à pointer")).toBeVisible();

  await page.getByRole("button", { name: "Effacer la recherche" }).click();
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeVisible();

  // Entrée sur le code exact : +1 puis barre vidée.
  await barre.fill(b.eq.barcode_uid.toLowerCase());
  await barre.press("Enter");
  await expect(barre).toHaveValue("");
  await expect.poll(() => quantiteSortie(api, presta.id, b.eq.id)).toBe(1);
  await expect(page.getByText("Tout est pointé.")).toBeVisible();
});

test("flight : un article trouvé ouvre le flight, pointage du flight entier", async ({
  page,
  api,
}) => {
  const flight = await creerEquipement(api, "Flight", {
    est_contenant: true,
    externe: true,
    fournisseur_nom: `Loueur ${randomUUID().slice(0, 6)}`,
  });
  const a = await creerLoue(api, "Dans flight", "Projecteur Lyre", { contenant_id: flight.id });
  const b = await creerLoue(api, "Autre flight", "Pied Télescopique", { contenant_id: flight.id });
  const presta = await creerPresta(api);
  const res = await api.post(`prestations/${presta.id}/allocations`, {
    data: { equipment_id: flight.id, inclure_contenu: true },
  });
  expect(res.status()).toBe(201);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  const entete = page.getByRole("button", { name: new RegExp(flight.nom) });
  await expect(entete).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("textbox", { name: "Scanner ou chercher" }).fill("projecteur lyre");
  await expect(entete).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(a.eq.nom, { exact: true })).toBeVisible();
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Tout recevoir" }).click();
  await expect.poll(() => quantiteSortie(api, presta.id, flight.id)).toBe(1);
  await expect.poll(() => quantiteSortie(api, presta.id, a.eq.id)).toBe(1);
  await expect.poll(() => quantiteSortie(api, presta.id, b.eq.id)).toBe(1);

  // Recherche vidée : retour à l'état choisi par l'utilisateur (replié).
  await page.getByRole("button", { name: "Effacer la recherche" }).click();
  await expect(entete).toHaveAttribute("aria-expanded", "false");
});

test("hors ligne : recherche et pointage mis en file, rejoués au retour", async ({
  page,
  context,
  api,
}) => {
  const a = await creerLoue(api, "Adapt off", "Adaptateur Hors Ligne");
  const b = await creerLoue(api, "Autre off", "Praticable");
  const presta = await creerPresta(api);
  await allouer(api, presta.id, a.eq.id);
  await allouer(api, presta.id, b.eq.id);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  await expect(page.getByText("2 unités à pointer")).toBeVisible();

  await context.setOffline(true);
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });
  await barre.fill("hors ligne");
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Pointer un", exact: true }).click();
  await expect(page.getByText("1/1 reçu")).toBeVisible();
  // Rien n'a atteint le serveur.
  expect(await quantiteSortie(api, presta.id, a.eq.id)).toBe(0);

  await context.setOffline(false);
  await expect.poll(() => quantiteSortie(api, presta.id, a.eq.id), { timeout: 45_000 }).toBe(1);
  expect(await quantiteSortie(api, presta.id, b.eq.id)).toBe(0);
});

/** N unités louées du même modèle et du même loueur (→ une pile). */
async function creerPileLouee(
  api: APIRequestContext,
  n: number,
  extra: Record<string, unknown> = {},
) {
  const modele = await creerModele(api, "Lyre Pile");
  const fournisseur_nom = `Loueur ${randomUUID().slice(0, 6)}`;
  const unites = [];
  for (let i = 0; i < n; i++) {
    unites.push(
      await creerEquipement(api, `Lyre ${i + 1}`, {
        externe: true,
        fournisseur_nom,
        modele_id: modele.id,
        ...extra,
      }),
    );
  }
  return { modele: modele.nom, unites };
}

async function sortiesPile(api: APIRequestContext, prestaId: number, ids: number[]) {
  const res = await api.get(`prestations/${prestaId}`);
  const { allocations } = (await res.json()) as { allocations: AllocationApi[] };
  return ids.map((id) => allocations.find((a) => a.equipment_id === id)?.quantite_sortie ?? -1);
}

test("pile : trois unités du même modèle, + trois fois → tout reçu", async ({ page, api }) => {
  const { modele, unites } = await creerPileLouee(api, 3);
  const presta = await creerPresta(api);
  for (const u of unites) await allouer(api, presta.id, u.id);
  const ids = unites.map((u) => u.id);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  await expect(page.getByText("0/3 reçus")).toBeVisible();
  await expect(page.getByText("3 unités à pointer")).toBeVisible();

  const plus = page.getByRole("button", { name: `Pointer un ${modele}`, exact: true });
  for (let i = 1; i <= 3; i++) {
    await plus.click();
    await expect(page.getByText(`${i}/3 reçus`)).toBeVisible();
  }
  await expect(plus).toBeDisabled();
  await expect(page.getByText("Tout est pointé.")).toBeVisible();
  await expect.poll(() => sortiesPile(api, presta.id, ids)).toEqual([1, 1, 1]);

  await page.getByRole("button", { name: `Retirer un ${modele}`, exact: true }).click();
  await expect(page.getByText("2/3 reçus")).toBeVisible();
  await expect.poll(() => sortiesPile(api, presta.id, ids)).toEqual([1, 1, 0]);
});

test("pile dans un flight : déplier le flight, pointer via la pile", async ({ page, api }) => {
  const flight = await creerEquipement(api, "Flight pile", {
    est_contenant: true,
    externe: true,
    fournisseur_nom: `Loueur ${randomUUID().slice(0, 6)}`,
  });
  const { modele, unites } = await creerPileLouee(api, 2, { contenant_id: flight.id });
  const presta = await creerPresta(api);
  const res = await api.post(`prestations/${presta.id}/allocations`, {
    data: { equipment_id: flight.id, inclure_contenu: true },
  });
  expect(res.status()).toBe(201);
  const ids = unites.map((u) => u.id);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  await page.getByRole("button", { name: new RegExp(flight.nom) }).click();
  await page.getByRole("button", { name: `Pointer un ${modele}`, exact: true }).click();
  await expect(page.getByText("1/2 reçus")).toBeVisible();
  await expect.poll(() => sortiesPile(api, presta.id, ids)).toEqual([1, 0]);
  expect(await quantiteSortie(api, presta.id, flight.id)).toBe(0);
});

test("hors ligne : pile pointée deux fois, rejouée au retour sans conflit", async ({
  page,
  context,
  api,
}) => {
  const { modele, unites } = await creerPileLouee(api, 3);
  const presta = await creerPresta(api);
  for (const u of unites) await allouer(api, presta.id, u.id);
  const ids = unites.map((u) => u.id);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  await expect(page.getByText("0/3 reçus")).toBeVisible();

  await context.setOffline(true);
  const plus = page.getByRole("button", { name: `Pointer un ${modele}`, exact: true });
  await plus.click();
  await plus.click();
  await expect(page.getByText("2/3 reçus")).toBeVisible();
  expect(await tailleFile(page)).toBe(2);
  expect(await sortiesPile(api, presta.id, ids)).toEqual([0, 0, 0]);

  await context.setOffline(false);
  await expect.poll(() => sortiesPile(api, presta.id, ids), { timeout: 45_000 }).toEqual([1, 1, 0]);
  await expect.poll(() => tailleFile(page), { timeout: 45_000 }).toBe(0);
  await page.goto("/conflits");
  await expect(page.getByText(modele)).toBeHidden();
});

/** Nombre d'évènements en attente dans la file de sync (IndexedDB). */
async function tailleFile(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("bpm_log");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const idb = open.result;
          const req = idb.transaction("sync_queue").objectStore("sync_queue").count();
          req.onsuccess = () => {
            idb.close();
            resolve(req.result);
          };
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

test("sortie : code inconnu refusé tout de suite, rien en file ; code du parc ajouté", async ({
  page,
  api,
}) => {
  const connu = await creerEquipement(api, "Parc sortie");
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });

  await barre.fill("INCONNU-E2E-1");
  await barre.press("Enter");
  await expect(page.getByText(/objet inconnu dans le parc, impossible de l'ajouter/)).toBeVisible();
  expect(await tailleFile(page)).toBe(0);

  await barre.fill(connu.barcode_uid);
  await barre.press("Enter");
  await expect(page.getByText(/objet inconnu/)).toBeHidden();
  await expect.poll(() => quantiteSortie(api, presta.id, connu.id), { timeout: 45_000 }).toBe(1);
});

test("hors ligne : code inconnu refusé sans rien mettre en file, connu accepté", async ({
  page,
  context,
  api,
}) => {
  const connu = await creerEquipement(api, "Parc hors ligne");
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /^Pointer la réception/ }).click();
  // Le miroir du parc est alimenté à l'ouverture de la prestation.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open("bpm_log");
            open.onsuccess = () => {
              const idb = open.result;
              const req = idb.transaction("equipments").objectStore("equipments").count();
              req.onsuccess = () => {
                idb.close();
                resolve(req.result);
              };
            };
          }),
      ),
    )
    .toBeGreaterThan(0);

  await context.setOffline(true);
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });
  await barre.fill("INCONNU-E2E-2");
  await barre.press("Enter");
  await expect(page.getByText(/objet inconnu dans le parc, impossible de l'ajouter/)).toBeVisible();
  expect(await tailleFile(page)).toBe(0);

  await barre.fill(connu.barcode_uid);
  await barre.press("Enter");
  await expect(page.getByText(/objet inconnu/)).toBeHidden();
  expect(await tailleFile(page)).toBe(1);

  await context.setOffline(false);
  await expect.poll(() => quantiteSortie(api, presta.id, connu.id), { timeout: 45_000 }).toBe(1);
  await expect.poll(() => tailleFile(page), { timeout: 45_000 }).toBe(0);
  await page.goto("/conflits");
  await expect(page.getByText("INCONNU-E2E-2")).toBeHidden();
});
