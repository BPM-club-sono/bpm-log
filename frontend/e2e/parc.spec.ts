import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, expect, test } from "./fixtures";

async function creerCategorie(api: APIRequestContext, nom: string, parent_id: number | null) {
  const res = await api.post("categories", { data: { nom, parent_id } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number };
}

/** Crée un matériel rangé dans une catégorie : à l'unité, il la tient de son modèle. */
async function creerDans(api: APIRequestContext, nom: string, categorie_id: number, extra = {}) {
  const m = await api.post("modeles", {
    data: { nom: `${nom} ${randomUUID().slice(0, 6)}`, categorie_id },
  });
  expect(m.status()).toBe(201);
  const { id } = (await m.json()) as { id: number };
  return creerEquipement(api, nom, { modele_id: id, ...extra });
}

test("filtrer par catégorie : le menu ajoute les sous-catégories, y compris hors ligne", async ({
  page,
  api,
  context,
}) => {
  const suffixe = randomUUID().slice(0, 6);
  const structure = await creerCategorie(api, `Structure ${suffixe}`, null);
  const prolyte = await creerCategorie(api, `Prolyte ${suffixe}`, structure.id);
  const son = await creerCategorie(api, `Son ${suffixe}`, null);
  const pont = await creerDans(api, "Pont", prolyte.id);
  const plateau = await creerDans(api, "Plateau", structure.id);
  const caisson = await creerDans(api, "Caisson", son.id);

  await page.goto("/inventaire");
  const ligne = (nom: string) => page.getByRole("link", { name: new RegExp(nom) });
  const menu = page.getByRole("dialog", { name: "Filtrer le parc" });
  const puce = (nom: string) => menu.getByRole("button", { name: `${nom} ${suffixe}` });
  const retirer = (nom: string) =>
    page.getByRole("button", { name: `Retirer le filtre ${nom} ${suffixe}` });
  await expect(ligne(caisson.nom)).toBeVisible();

  // Les sous-catégories n'apparaissent qu'une fois la catégorie choisie.
  await page.getByRole("button", { name: "Filtrer" }).click();
  await expect(puce("Structure")).toBeVisible();
  await expect(puce("Prolyte")).toHaveCount(0);
  // La feuille est posée : on mesure après son entrée.
  await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const avant = await puce("Son").boundingBox();
  await puce("Structure").click();
  await expect(menu.getByRole("button", { name: "Voir 2 équipements" })).toBeVisible();
  await puce("Prolyte").click();
  // Rien n'a bougé sous le doigt.
  expect(await puce("Son").boundingBox()).toEqual(avant);
  await menu.getByRole("button", { name: "Voir 1 équipement" }).click();
  await expect(menu).toHaveCount(0);
  await expect(ligne(pont.nom)).toBeVisible();
  await expect(ligne(plateau.nom)).toHaveCount(0);

  // Le retour depuis une fiche retrouve le filtre.
  await ligne(pont.nom).click();
  await expect(page).toHaveURL(/\/inventaire\/\d+$/);
  await page.goBack();
  await expect(retirer("Prolyte")).toBeVisible();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(ligne(pont.nom)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(ligne(pont.nom)).toBeVisible();
  await expect(ligne(caisson.nom)).toHaveCount(0);
  // Refermer la sous-catégorie dans le menu remonte d'un niveau.
  await page.getByRole("button", { name: "Filtrer, 2 filtres actifs" }).click();
  await puce("Prolyte").click();
  await menu.getByRole("button", { name: "Fermer" }).click();
  await expect(ligne(plateau.nom)).toBeVisible();
  await expect(ligne(caisson.nom)).toHaveCount(0);
  await context.setOffline(false);

  // Sur la page, retirer la puce rend tout le parc.
  await retirer("Structure").click();
  await expect(ligne(caisson.nom)).toBeVisible();
});

test("les états se cumulent avec la catégorie, « Tout effacer » rend tout le parc", async ({
  page,
  api,
}) => {
  const suffixe = randomUUID().slice(0, 6);
  const cat = await creerCategorie(api, `Écran ${suffixe}`, null);
  const enPanne = await creerDans(api, "Dalle", cat.id);
  const sain = await creerDans(api, "Processeur", cat.id);
  const res = await api.patch(`equipments/${enPanne.id}`, { data: { statut_actuel: "En_Panne" } });
  expect(res.ok()).toBe(true);

  await page.goto("/inventaire");
  const ligne = (nom: string) => page.getByRole("link", { name: new RegExp(nom) });
  await expect(ligne(sain.nom)).toBeVisible();
  await page.getByRole("button", { name: "Filtrer" }).click();
  const menu = page.getByRole("dialog", { name: "Filtrer le parc" });
  await menu.getByRole("button", { name: `Écran ${suffixe}` }).click();
  await menu.getByRole("button", { name: /^En panne/ }).click();
  await menu.getByRole("button", { name: "Voir 1 équipement" }).click();
  await expect(ligne(enPanne.nom)).toBeVisible();
  await expect(ligne(sain.nom)).toHaveCount(0);

  await page.getByRole("button", { name: "Filtrer, 3 filtres actifs" }).click();
  await menu.getByRole("button", { name: "Tout effacer" }).click();
  await page.keyboard.press("Escape");
  await expect(ligne(sain.nom)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Retirer le filtre/ })).toHaveCount(0);
});

test("fournisseur : BPM d'office, la recherche signale le loué", async ({ page, api }) => {
  const s = randomUUID().slice(0, 6);
  const loueur = `Loueur ${s}`;
  const bpm = await creerEquipement(api, `Kara ${s}`);
  const loue = await creerEquipement(api, `Kara ${s} loc`, {
    externe: true,
    fournisseur_nom: loueur,
  });

  await page.goto("/inventaire");
  const ligne = (nom: string) => page.getByRole("link", { name: new RegExp(nom) });
  const menu = page.getByRole("dialog", { name: "Filtrer le parc" });
  await expect(page.getByRole("button", { name: "Retirer le filtre BPM" })).toBeVisible();
  await expect(ligne(bpm.nom)).toBeVisible();
  await expect(ligne(loue.nom)).toHaveCount(0);

  await page.getByPlaceholder("Nom, code-barres ou modèle…").fill(`Kara ${s}`);
  await page.getByRole("button", { name: "1 résultat chez un autre fournisseur" }).click();
  await expect(ligne(loue.nom)).toBeVisible();
  await expect(ligne(bpm.nom)).toBeVisible();

  await page.getByRole("button", { name: "Filtrer" }).click();
  await expect(menu.getByRole("button", { name: /^Loué/ })).toHaveCount(0);
  await menu.getByRole("button", { name: loueur }).click();
  await menu.getByRole("button", { name: "Voir 1 équipement" }).click();
  await expect(ligne(loue.nom)).toBeVisible();
  await expect(ligne(bpm.nom)).toHaveCount(0);

  // Le choix survit au retour d'une fiche.
  await ligne(loue.nom).click();
  await expect(page).toHaveURL(/\/inventaire\/\d+$/);
  await page.goBack();
  await expect(page.getByRole("button", { name: `Retirer le filtre ${loueur}` })).toBeVisible();
  await expect(ligne(bpm.nom)).toHaveCount(0);
});

test("stock bas : de l'accueil au matériel, puis retour à tout le parc", async ({ page, api }) => {
  const bas = await creerEquipement(api, "Barnier", {
    quantite: { depart: 1, seuil_alerte: 3, unite: "rouleau" },
  });
  const eq = await creerEquipement(api, "Enceinte parc");

  await page.goto("/");
  await page.getByRole("link", { name: /Stock bas/ }).click();
  await expect(page.getByRole("link", { name: new RegExp(bas.nom) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(eq.nom) })).toHaveCount(0);

  await page.getByRole("button", { name: "Retirer le filtre Stock bas" }).click();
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
