import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";
import { fichierMvr, type ObjetMvr } from "./support/mvr";

// Le plan ne sert que sur ordinateur : le projet e2e, lui, émule un téléphone.
test.use({
  viewport: { width: 1440, height: 900 },
  isMobile: false,
  hasTouch: false,
  deviceScaleFactor: 1,
});

async function creerPresta(api: APIRequestContext) {
  const res = await api.post("prestations", {
    data: { nom: `Plan ${randomUUID().slice(0, 8)}`, type: "Interne", date_debut: "2033-10-31" },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; nom: string };
}

async function nbAllocations(api: APIRequestContext, id: number): Promise<number> {
  const presta = (await (await api.get(`prestations/${id}`)).json()) as { allocations: unknown[] };
  return presta.allocations.length;
}

test("déposer un plan, associer, ajouter, puis le remplacer", async ({ page, api }) => {
  const pont = await creerModele(api, "Pont");
  const lyre = await creerModele(api, "Lyre");
  for (const m of [pont, pont, lyre]) await creerEquipement(api, m.nom, { modele_id: m.id });
  const presta = await creerPresta(api);
  // Inconnu du Parc : c'est à l'utilisateur de dire que c'est la lyre.
  const acme = `ACME ${randomUUID().slice(0, 8)}`;
  const objets: ObjetMvr[] = [
    { balise: "Truss", nom: pont.nom, uuid: "P1" },
    { balise: "Truss", nom: pont.nom, uuid: "P2", x: 1000 },
    { balise: "Truss", nom: pont.nom, uuid: "P3", x: 2000 },
    { balise: "Fixture", nom: acme, uuid: "F1" },
    { balise: "SceneObject", nom: "Haut-parleur", uuid: "S1" },
    { balise: "SceneObject", nom: "Géométrie", uuid: "G1" },
  ];

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /Plan Vectorworks/ }).click();
  await page.locator('input[type="file"]').setInputFiles(fichierMvr("Halloween.mvr", objets));

  const lignePont = page.getByRole("listitem").filter({ hasText: pont.nom });
  const ligneAcme = page.getByRole("listitem").filter({ hasText: acme });
  await expect(lignePont).toContainText("2 à ajouter");
  await expect(lignePont).toContainText("1 manquant");
  await expect(ligneAcme).toContainText("À associer");
  await expect(page.getByRole("listitem").filter({ hasText: "Haut-parleur" })).toContainText(
    "Indicatif",
  );
  await expect(page.getByText("1 élément de décor non listé.")).toBeVisible();
  expect(await nbAllocations(api, presta.id)).toBe(0);

  await ligneAcme.getByRole("button").click();
  const feuille = page.getByRole("dialog", { name: acme });
  await feuille.getByLabel("Modèle").fill(lyre.nom);
  await feuille.getByRole("button", { name: lyre.nom, exact: true }).click();
  await expect(feuille).toHaveCount(0);
  await expect(ligneAcme).toContainText("1 à ajouter");

  await page.getByRole("button", { name: "Ajouter 3 objets à la prestation" }).click();
  await expect(page.getByText("3 objets ajoutés à la prestation.")).toBeVisible();
  await expect(ligneAcme).toContainText("Dans la prestation");
  await expect(page.getByRole("button", { name: "Rien à ajouter" })).toBeDisabled();
  expect(await nbAllocations(api, presta.id)).toBe(3);

  // Nouvel export : un pont déplacé, un retiré. La prestation, elle, ne bouge pas.
  await page.locator('input[type="file"]').setInputFiles(
    fichierMvr("Halloween v2.mvr", [
      { balise: "Truss", nom: pont.nom, uuid: "P1", x: 500 },
      ...objets.slice(3),
    ]),
  );
  await expect(page.getByText("Halloween v2.mvr")).toBeVisible();
  const ecarts = page.getByRole("region", { name: "Changements du plan" });
  await expect(ecarts).toContainText("2 retirés, 1 déplacé");
  await expect(page.getByText("1 de plus dans la prestation que sur le plan")).toBeVisible();
  expect(await nbAllocations(api, presta.id)).toBe(3);

  // Le plan est encore là au retour.
  await page.reload();
  await expect(page.getByText("Halloween v2.mvr")).toBeVisible();
});

test("un fichier qui n'est pas un plan est refusé avec un message", async ({ page, api }) => {
  const presta = await creerPresta(api);
  await page.goto(`/prestations/${presta.id}/plan`);
  await page.locator('input[type="file"]').setInputFiles({
    name: "photo.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("rien"),
  });
  await expect(page.getByRole("alert")).toContainText("Plan MVR illisible");
  await expect(page.getByText("Déposer un plan MVR")).toBeVisible();
});

test("bilan à côté de la liste", async ({ page, api }) => {
  const presta = await creerPresta(api);
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: {
      fichier: fichierMvr("p.mvr", [{ balise: "Truss", nom: "Inconnu", uuid: "A" }]),
    },
  });
  const bilan = page.getByRole("region", { name: "Bilan du plan" });
  const ligne = page.getByRole("listitem").filter({ hasText: "Inconnu" });

  await page.goto(`/prestations/${presta.id}/plan`);
  await expect(ligne).toBeVisible();
  const [b, l] = [(await bilan.boundingBox())!, (await ligne.boundingBox())!];
  expect(l.x).toBeGreaterThan(b.x + b.width);
  expect(l.width).toBeGreaterThan(600);
});

test("hors ligne, l'écran le dit au lieu d'échouer", async ({ page, api, context }) => {
  const presta = await creerPresta(api);
  await page.goto(`/prestations/${presta.id}/plan`);
  await expect(page.getByText("Déposer un plan MVR")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole("alert")).toContainText("Il faut du réseau");
  await expect(page.getByText("Déposer un plan MVR")).toHaveCount(0);
});

test.describe("sur téléphone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("pas de ligne sur la prestation, et le plan renvoie vers un ordinateur", async ({
    page,
    api,
  }) => {
    const presta = await creerPresta(api);
    const appelsPlan: string[] = [];
    page.on("request", (r) => {
      if (/\/api\/prestations\/\d+\/plan/.test(r.url())) appelsPlan.push(r.url());
    });

    await page.goto(`/prestations/${presta.id}`);
    await expect(page.getByRole("link", { name: /Poids et prix/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Plan Vectorworks/ })).toHaveCount(0);

    await page.goto(`/prestations/${presta.id}/plan`);
    await expect(page.getByText("Ouvre le plan sur un ordinateur.")).toBeVisible();
    await expect(page.getByRole("link", { name: presta.nom })).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(appelsPlan).toEqual([]);

    // Fenêtre élargie : l'écran suit, sans rechargement.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByText("Déposer un plan MVR")).toBeVisible();
  });
});
