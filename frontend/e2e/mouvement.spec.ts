import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, expect, test } from "./fixtures";

async function creerPresta(api: APIRequestContext, unites: { id: number }[]) {
  const res = await api.post("prestations", {
    data: { nom: `Mouvement ${randomUUID().slice(0, 8)}`, type: "Externe" },
  });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: number };
  for (const u of unites) {
    const a = await api.post(`prestations/${id}/allocations`, { data: { equipment_id: u.id } });
    expect(a.status()).toBe(201);
  }
  return id;
}

test("pointer ne déplace pas les boutons pendant la synchro", async ({ page, api }) => {
  const a = await creerEquipement(api, "Ligne A");
  const b = await creerEquipement(api, "Ligne B");
  const id = await creerPresta(api, [a, b]);
  await page.route("**/api/sync/batch", async (route) => {
    await new Promise((ok) => setTimeout(ok, 400));
    await route.continue();
  });
  await page.goto(`/prestations/${id}?mode=sortie`);

  const ligne = page.getByTestId(`ligne-${b.nom}`);
  await expect(ligne).toBeVisible();
  await page.waitForTimeout(400); // entrée de la page terminée
  // Relève la position de la ligne à chaque image, pendant et après l'envoi.
  await ligne.evaluate((el) => {
    const vues: number[] = [];
    (window as unknown as { vues: number[] }).vues = vues;
    const lire = () => {
      vues.push(Math.round(el.getBoundingClientRect().top));
      requestAnimationFrame(lire);
    };
    lire();
  });
  const envoi = page.waitForResponse("**/api/sync/batch");
  await page.getByTestId(`ligne-${a.nom}`).getByRole("button", { name: "Pointer un" }).click();
  await envoi;
  await page.waitForTimeout(200);
  const vues = await page.evaluate(() => (window as unknown as { vues: number[] }).vues);
  expect(vues.length).toBeGreaterThan(10);
  expect(new Set(vues).size).toBe(1);
});

test("un scan dit ce qu'il a compté, et un second refuse d'aller plus loin", async ({
  page,
  api,
}) => {
  const a = await creerEquipement(api, "Scan A");
  const b = await creerEquipement(api, "Scan B");
  const id = await creerPresta(api, [a, b]);
  await page.goto(`/prestations/${id}?mode=sortie`);
  const barre = page.getByRole("textbox", { name: "Scanner ou chercher" });

  await barre.fill(a.barcode_uid);
  await barre.press("Enter");
  await expect(page.getByText(`${a.nom}, 1/1`)).toBeVisible();
  await barre.fill(a.barcode_uid);
  await barre.press("Enter");
  await expect(page.getByText(`${a.nom} : déjà pointé en entier.`)).toBeVisible();
  await barre.fill(b.barcode_uid);
  await barre.press("Enter");
  await expect(page.getByText("Tout est pointé.")).toBeVisible();
});

test("feuille : Échap la ferme et rend la main à la page", async ({ page, api }) => {
  const id = await creerPresta(api, []);
  await page.goto(`/prestations/${id}/ajouter`);
  await page.getByPlaceholder("Modèle, nom ou code…").fill("Machine à fumée");
  const ouvrir = page.getByRole("button", { name: /Créer « Machine à fumée »/ });
  await ouvrir.click();
  const feuille = page.getByRole("dialog", { name: "Nouvelle fiche" });
  await expect(feuille).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(feuille).toHaveCount(0);
  await expect(page.locator(".voile")).toHaveCount(0);
  await page.getByRole("link", { name: "Préparer la liste" }).click();
  await expect(page).toHaveURL(new RegExp(`/prestations/${id}\\?mode=materiel$`));
});

test("hors ligne puis de retour : l'envoi est confirmé", async ({ page, api, context }) => {
  const a = await creerEquipement(api, "Envoi A");
  const id = await creerPresta(api, [a]);
  await page.goto(`/prestations/${id}?mode=sortie`);
  await expect(page.getByTestId(`ligne-${a.nom}`)).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Pointer un", exact: true }).click();
  await expect(page.getByText(/Hors ligne.*1 en attente/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Action envoyée.")).toBeVisible({ timeout: 15_000 });
});

for (const reduit of [false, true]) {
  test(`changer d'écran ${reduit ? "ne déplace rien si l'appareil le demande" : "glisse dans le sens de la visite"}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: reduit ? "reduce" : "no-preference" });
    await page.goto("/inventaire");
    await expect(page.getByRole("heading", { name: "Parc matériel" })).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { departs: string[] };
      w.departs = [];
      const origine = Element.prototype.animate;
      Element.prototype.animate = function (images, options) {
        w.departs.push(JSON.stringify(images));
        return origine.call(this, images, options);
      };
    });
    const departs = () =>
      page.evaluate(() => (window as unknown as { departs: string[] }).departs.join(" "));

    await page.getByRole("link", { name: "Gérer", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Gérer le parc" })).toBeVisible();
    expect((await departs()).includes("translateX(24px)")).toBe(!reduit);
    await page.getByRole("link", { name: "Parc", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Parc matériel" })).toBeVisible();
    expect((await departs()).includes("translateX(-24px)")).toBe(!reduit);
    expect(await departs()).toContain('"opacity":0');
  });
}
