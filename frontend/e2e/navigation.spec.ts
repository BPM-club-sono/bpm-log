import { randomUUID } from "node:crypto";
import { creerEquipement, expect, test } from "./fixtures";

test("les cinq onglets mènent à leur domaine, et le gardent allumé en profondeur", async ({
  page,
}) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  for (const [onglet, titre] of [
    ["Prestations", "Prestations"],
    ["Scanner", "Scanner"],
    ["Parc", "Parc matériel"],
    ["Pannes", "Pannes"],
    ["Accueil", "Tableau de bord"],
  ]) {
    await nav.getByRole("link", { name: onglet }).click();
    await expect(page.getByRole("heading", { name: titre, level: 1 })).toBeVisible();
    await expect(nav.getByRole("link", { name: onglet })).toHaveAttribute("aria-current", "page");
  }

  // Ce qui sert rarement est derrière « Gérer », et reste dans Parc.
  for (const [entree, titre] of [
    [/^Étiquettes/, "Étiquettes"],
    [/^Rangement/, "Rangement"],
    [/^Gérer les lieux/, "Lieux de rangement"],
    [/^Modèles/, "Modèles"],
    [/^Catégories et champs/, "Fiches techniques"],
    [/^Connecteurs/, "Fiches techniques"],
    [/^Fournisseurs/, "Fournisseurs"],
  ] as const) {
    await nav.getByRole("link", { name: "Parc" }).click();
    await page.getByRole("link", { name: "Gérer", exact: true }).click();
    await page.getByRole("link", { name: entree }).click();
    await expect(page.getByRole("heading", { name: titre, level: 1 })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Parc" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Gérer", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Gérer le parc" })).toBeVisible();
  }
});

test("déclarer une panne en deux gestes, puis la retrouver sans responsable", async ({
  page,
  api,
}) => {
  const eq = await creerEquipement(api, "Enceinte nav");
  await page.goto("/");
  await page.getByRole("link", { name: "Pannes", exact: true }).click();
  await page.getByRole("link", { name: "Déclarer une panne" }).click();
  await page.getByPlaceholder("Nom ou code-barres…").fill(eq.nom);
  await page.getByRole("button", { name: new RegExp(eq.nom) }).click();
  await page.getByRole("button", { name: "Enregistrer la panne" }).click();
  await expect(page.getByText("Panne enregistrée")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: /Pannes sans responsable/ }).click();
  await expect(page.getByRole("button", { name: "Sans responsable" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText(eq.nom)).toBeVisible();
});

test("pointage ouvert depuis le scanner, et retrouvé après rechargement hors ligne", async ({
  page,
  api,
  context,
}) => {
  // Très ancienne et non clôturée : passe devant les prestations des autres tests.
  const nom = `Départ ${randomUUID().slice(0, 8)}`;
  const jour = new Date().toLocaleDateString("sv-SE");
  const res = await api.post("prestations", {
    data: { nom, type: "Externe", date_debut: "2000-01-01", date_fin: jour },
  });
  expect(res.status()).toBe(201);

  await page.goto("/scan");
  await page.getByRole("link", { name: `Pointer la sortie, ${nom}` }).click();
  await expect(page.getByRole("heading", { name: "Pointer la sortie" })).toBeVisible();
  await expect(page.getByRole("link", { name: nom })).toBeVisible();
  await expect(page).toHaveURL(/mode=sortie/);
  await expect(page.getByRole("textbox", { name: "Scanner ou chercher" })).toBeVisible();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole("link", { name: nom })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Scanner ou chercher" })).toBeVisible();
  await context.setOffline(false);
});

test("hors ligne, la police d'icônes est servie par l'app", async ({ page, context }) => {
  const externes: string[] = [];
  page.on("request", (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) externes.push(r.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  const chargee = await page.evaluate(async () => {
    const faces = await document.fonts.load('24px "Material Symbols Outlined"', "home");
    return faces.length > 0;
  });
  expect(chargee).toBe(true);
  expect(externes).toEqual([]);
  await context.setOffline(false);
});

test("apparence : le choix clair s'applique et survit au rechargement", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/profil");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", "clair");
  await page.getByRole("button", { name: "Clair" }).click();
  await expect(html).toHaveAttribute("data-theme", "clair");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "clair");
  await page.getByRole("button", { name: "Auto" }).click();
  await expect(html).not.toHaveAttribute("data-theme", "clair");
});
