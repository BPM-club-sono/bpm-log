import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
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
  await page.getByRole("button", { name: "Réception" }).click();
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });
  await expect(page.getByText("2 éléments incomplets")).toBeVisible();

  await barre.fill(a.modele.toLowerCase().replace("â", "a"));
  await expect(page.getByText(a.eq.nom, { exact: true })).toBeVisible();
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();

  // Entrée sur du texte avec résultat : rien n'est pointé, le filtre reste.
  await barre.press("Enter");
  await expect(barre).not.toHaveValue("");
  await expect(page.getByText("0/1 reçu")).toBeVisible();

  await page.getByRole("button", { name: "Pointer un" }).click();
  await expect(page.getByText("1/1 reçu")).toBeVisible();
  await expect.poll(() => quantiteSortie(api, presta.id, a.eq.id)).toBe(1);
  // Le compteur reste calculé sur toute la liste.
  await expect(page.getByText("2 éléments incomplets")).toBeHidden();
  await expect(page.getByText("1 élément incomplet")).toBeVisible();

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
  await page.getByRole("button", { name: "Réception" }).click();
  const entete = page.getByRole("button", { name: new RegExp(flight.nom) });
  await expect(entete).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("textbox", { name: "Scanner ou chercher" }).fill("projecteur lyre");
  await expect(entete).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(a.eq.nom, { exact: true })).toBeVisible();
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Recevoir" }).click();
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
  await page.getByRole("button", { name: "Réception" }).click();
  await expect(page.getByText("2 éléments incomplets")).toBeVisible();

  await context.setOffline(true);
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });
  await barre.fill("hors ligne");
  await expect(page.getByText(b.eq.nom, { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Pointer un" }).click();
  await expect(page.getByText("1/1 reçu")).toBeVisible();
  // Rien n'a atteint le serveur.
  expect(await quantiteSortie(api, presta.id, a.eq.id)).toBe(0);

  await context.setOffline(false);
  await expect.poll(() => quantiteSortie(api, presta.id, a.eq.id), { timeout: 45_000 }).toBe(1);
  expect(await quantiteSortie(api, presta.id, b.eq.id)).toBe(0);
});
