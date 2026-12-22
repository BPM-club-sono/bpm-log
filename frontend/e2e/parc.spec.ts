import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, expect, test } from "./fixtures";

async function creerCategorie(api: APIRequestContext, nom: string, parent_id: number | null) {
  const res = await api.post("categories", { data: { nom, parent_id } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number };
}

test("filtrer le parc par catégorie, puis sous-catégorie, y compris hors ligne", async ({
  page,
  api,
  context,
}) => {
  const suffixe = randomUUID().slice(0, 6);
  const structure = await creerCategorie(api, `Structure ${suffixe}`, null);
  const prolyte = await creerCategorie(api, `Prolyte ${suffixe}`, structure.id);
  const son = await creerCategorie(api, `Son ${suffixe}`, null);
  // Un matériel unitaire tient sa catégorie de son modèle.
  const creer = async (nom: string, categorie_id: number) => {
    const m = await api.post("modeles", { data: { nom: `${nom} ${suffixe}`, categorie_id } });
    expect(m.status()).toBe(201);
    return creerEquipement(api, nom, { modele_id: ((await m.json()) as { id: number }).id });
  };
  const pont = await creer("Pont", prolyte.id);
  const plateau = await creer("Plateau", structure.id);
  const caisson = await creer("Caisson", son.id);

  await page.goto("/inventaire");
  const ligne = (nom: string) => page.getByRole("link", { name: new RegExp(nom) });
  const puce = (nom: string) => page.getByRole("button", { name: `${nom} ${suffixe}` });

  await puce("Structure").click();
  await expect(ligne(pont.nom)).toBeVisible();
  await expect(ligne(plateau.nom)).toBeVisible();
  await expect(ligne(caisson.nom)).toHaveCount(0);

  await puce("Prolyte").click();
  await expect(ligne(pont.nom)).toBeVisible();
  await expect(ligne(plateau.nom)).toHaveCount(0);

  // Le retour depuis une fiche retrouve le filtre.
  await ligne(pont.nom).click();
  await expect(page).toHaveURL(/\/inventaire\/\d+$/);
  await page.goBack();
  await expect(puce("Prolyte")).toHaveAttribute("aria-pressed", "true");

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(ligne(pont.nom)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(puce("Prolyte")).toHaveAttribute("aria-pressed", "true");
  await expect(ligne(pont.nom)).toBeVisible();
  await expect(ligne(caisson.nom)).toHaveCount(0);
  await context.setOffline(false);

  // Retirer la puce remonte d'un niveau, puis à tout le parc.
  await puce("Prolyte").click();
  await expect(ligne(plateau.nom)).toBeVisible();
  await puce("Structure").click();
  await expect(ligne(caisson.nom)).toBeVisible();
});

test("stock bas : de l'accueil au consommable, puis retour à tout le parc", async ({
  page,
  api,
}) => {
  const nom = `Barnier ${randomUUID().slice(0, 6)}`;
  const res = await api.post("equipments", {
    data: { nom, type: "consommable", stock_actuel: 1, seuil_alerte: 3, unite: "rouleau" },
  });
  expect(res.status()).toBe(201);
  const eq = await creerEquipement(api, "Enceinte parc");

  await page.goto("/");
  await page.getByRole("link", { name: /Consommables bas/ }).click();
  await expect(page.getByRole("button", { name: "Stock bas" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("link", { name: new RegExp(nom) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(eq.nom) })).toHaveCount(0);

  await page.getByRole("button", { name: "Filtrer" }).click();
  await expect(page.getByRole("link", { name: new RegExp(eq.nom) })).toBeVisible();
});

test.describe("membre Tech", () => {
  test("Gérer ne montre que ce qui est utile en consultation", async ({ page }) => {
    // Le rôle vient de l'API : on le remplace dans la réponse, sans mode de test côté serveur.
    await page.route("**/api/auth/me", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), role: "Tech" } });
    });
    await page.goto("/gestion");
    await expect(page.getByRole("link", { name: /^Rangement/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Étiquettes/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Fournisseurs/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Gérer les lieux/ })).toHaveCount(0);
  });
});
