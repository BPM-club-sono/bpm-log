import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";

interface Fiche {
  modele_id: number | null;
  quantite: { actuelle: number; quantite_attendue: number | null } | null;
}
const fiche = async (api: APIRequestContext, id: number) =>
  (await (await api.get(`equipments/${id}`)).json()) as Fiche;

test("compter hors ligne un flight de câbles, même en quittant la fiche", async ({
  page,
  context,
  api,
}) => {
  const eq = await creerEquipement(api, "Flight XLR", {
    quantite: { depart: 38, quantite_attendue: 40, unite: "câbles" },
  });
  const serveur = async () => (await fiche(api, eq.id)).quantite?.actuelle;
  const nombre = page.getByTestId("quantite-actuelle");

  await page.goto("/inventaire");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(`/inventaire/${eq.id}`);
  await expect(page.getByText("40 attendus, il en manque 2")).toBeVisible();
  await expect(nombre).toHaveText("38");

  await context.setOffline(true);
  const retirer = page.getByRole("button", { name: "Retirer une unité" });
  await retirer.click();
  await retirer.click();
  await retirer.click();
  await page.getByRole("button", { name: "Ajouter une unité" }).click();
  await expect(nombre).toHaveText("36");
  await expect(page.getByText("40 attendus, il en manque 4")).toBeVisible();
  await expect(page.getByText("Hors ligne — 4 en attente")).toBeVisible();

  // Rouvrir la fiche sans réseau montre le nombre compté, pas celui du cache.
  await page.reload();
  await expect(nombre).toHaveText("36");
  expect(await serveur()).toBe(38);

  await context.setOffline(false);
  await expect(page.getByText(/en attente/)).toBeHidden();
  await expect.poll(serveur).toBe(36);
  await page.reload();
  await expect(nombre).toHaveText("36");
});

test("créer un matériel compté, avec alerte de stock bas", async ({ page, api }) => {
  const nom = `Barnier ${Date.now()}`;
  await page.goto("/inventaire/nouveau");
  await page.getByLabel("Nom", { exact: true }).fill(nom);
  await expect(page.getByLabel("Nombre d'exemplaires")).toBeVisible();
  await page.getByRole("checkbox", { name: /Compter la quantité/ }).check();
  // Une fiche comptée n'a ni exemplaires ni modèle.
  await expect(page.getByLabel("Nombre d'exemplaires")).toHaveCount(0);
  await page.getByLabel("Combien maintenant").fill("6");
  await page.getByLabel("Unité (facultatif)").fill("rouleaux");
  await page.getByLabel("Alerter à (facultatif)").fill("5");
  await page.getByRole("button", { name: "Créer l'équipement" }).click();

  await expect(page.getByRole("heading", { name: nom })).toBeVisible();
  await expect(page.getByTestId("quantite-actuelle")).toHaveText("6");
  await expect(page.getByText("Alerte à 5 ou moins")).toBeVisible();
  await page.getByRole("button", { name: "Retirer une unité" }).click();
  await expect(page.getByText("Stock bas, alerte à 5 ou moins")).toBeVisible();
  const id = Number(page.url().split("/").pop());
  await expect.poll(async () => (await fiche(api, id)).quantite?.actuelle).toBe(5);
});

test("passer une fiche de l'unité au comptage, puis revenir", async ({ page, api }) => {
  const modele = await creerModele(api, "Multipaire");
  const eq = await creerEquipement(api, "Multipaire", { modele_id: modele.id });
  await page.goto(`/inventaire/${eq.id}`);
  await page.getByRole("button", { name: "Modifier" }).click();
  await page.getByRole("checkbox", { name: /Compter la quantité/ }).check();
  await expect(page.getByText(`Elle quitte le modèle ${modele.nom}`)).toBeVisible();
  await page.getByLabel("Combien maintenant").fill("12");
  await page.getByLabel("Nombre attendu (facultatif)").fill("12");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("12 attendus, le compte y est")).toBeVisible();
  expect((await fiche(api, eq.id)).modele_id).toBeNull();

  // Régler ne touche pas au nombre compté.
  await page.getByRole("button", { name: "Modifier" }).click();
  await expect(page.getByLabel("Combien maintenant")).toHaveCount(0);
  await page.getByLabel("Nombre attendu (facultatif)").fill("15");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("15 attendus, il en manque 3")).toBeVisible();

  await page.getByRole("button", { name: "Modifier" }).click();
  await page.getByRole("checkbox", { name: /Compter la quantité/ }).uncheck();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { name: eq.nom })).toBeVisible();
  await expect(page.getByTestId("quantite-actuelle")).toHaveCount(0);
  expect((await fiche(api, eq.id)).quantite).toBeNull();
});
