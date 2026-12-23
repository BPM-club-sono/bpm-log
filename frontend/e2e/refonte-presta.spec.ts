import { randomUUID } from "node:crypto";
import type { APIRequestContext, Locator } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";

type Alloc = { equipment_id: number; quantite: number; quantite_sortie: number };

async function creerPresta(api: APIRequestContext, ids: number[] = [], extra = {}) {
  const res = await api.post("prestations", {
    data: { nom: `Refonte ${randomUUID().slice(0, 8)}`, type: "Externe", ...extra },
  });
  expect(res.status()).toBe(201);
  const presta = (await res.json()) as { id: number; nom: string };
  for (const equipment_id of ids) {
    const r = await api.post(`prestations/${presta.id}/allocations`, {
      data: { equipment_id, inclure_contenu: true },
    });
    expect(r.status()).toBe(201);
  }
  return presta;
}

async function allocations(api: APIRequestContext, id: number): Promise<Alloc[]> {
  return ((await (await api.get(`prestations/${id}`)).json()) as { allocations: Alloc[] })
    .allocations;
}

const x = async (l: Locator) => Math.round((await l.boundingBox())!.x);
const y = async (l: Locator) => Math.round((await l.boundingBox())!.y);

test("créer, modifier puis supprimer une prestation", async ({ page, api }) => {
  const nom = `Gala ${randomUUID().slice(0, 8)}`;
  await page.goto("/prestations");
  await page.getByRole("link", { name: "Nouvelle" }).click();
  await page.getByLabel("Nom", { exact: true }).fill(nom);
  await page.getByLabel("Client (facultatif)").fill("BDE");
  await page.getByLabel("Début").fill("2032-05-04");
  await page.getByLabel("Fin").fill("2032-05-02");
  await expect(page.getByText("La fin doit être après le début.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Créer la prestation" })).toBeDisabled();
  await page.getByLabel("Fin").fill("2032-05-05");
  await page.getByRole("button", { name: "Externe" }).click();
  await page.getByRole("button", { name: "Créer la prestation" }).click();

  // On arrive sur le sommaire : la première étape est signalée.
  await expect(page.getByRole("heading", { name: nom })).toBeVisible();
  const etapes = page.getByRole("list", { name: "Étapes" });
  await expect(etapes.getByRole("link", { name: /Préparer la liste/ })).toContainText("À faire");
  const id = Number(page.url().split("/").pop());

  await page.getByRole("link", { name: /Nom, client et dates/ }).click();
  await expect(page.getByLabel("Début")).toHaveValue("2032-05-04");
  await page.getByLabel("Nom", { exact: true }).fill(`${nom} bis`);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { name: `${nom} bis` })).toBeVisible();

  await page.getByRole("link", { name: /Nom, client et dates/ }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Supprimer la prestation" }).click();
  await expect(page).toHaveURL(/\/prestations$/);
  await expect(page.getByText(`${nom} bis`)).toHaveCount(0);
  expect((await api.get(`prestations/${id}`)).status()).toBe(404);
});

test("liste : colonnes alignées, retirer ne fait rien bouger, « Annuler » remet", async ({
  page,
  api,
}) => {
  const modele = await creerModele(api, "Lyre");
  const u1 = await creerEquipement(api, "Lyre", { modele_id: modele.id });
  const u2 = await creerEquipement(api, "Lyre", { modele_id: modele.id });
  const seul = await creerEquipement(api, "Console");
  const caisse = await creerEquipement(api, "Flight", { est_contenant: true });
  await creerEquipement(api, "Câble", { contenant_id: caisse.id });
  const presta = await creerPresta(api, [u1.id, u2.id, seul.id, caisse.id]);

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  const lignes = [
    page.getByTestId(`pile-${modele.nom}`),
    page.getByTestId(`ligne-${seul.nom}`),
    page.getByTestId(`flight-${caisse.nom}`),
  ];
  const noms = [modele.nom, seul.nom, caisse.nom];
  await expect(lignes[2]).toBeVisible();
  await page.waitForTimeout(400); // entrée de la page terminée
  const [xNom, xMoins, xPlus] = [new Set<number>(), new Set<number>(), new Set<number>()];
  for (const [i, l] of lignes.entries()) {
    xNom.add(await x(l.getByText(noms[i], { exact: true })));
    const boutons = l.getByRole("button", { name: /^(Retirer|Ajouter|Remettre) / });
    await expect(boutons).toHaveCount(2);
    for (const b of await boutons.all()) {
      const boite = (await b.boundingBox())!;
      expect(boite.width).toBeGreaterThanOrEqual(44);
      expect(boite.height).toBeGreaterThanOrEqual(44);
    }
    xMoins.add(await x(boutons.first()));
    xPlus.add(await x(boutons.last()));
  }
  expect([xNom.size, xMoins.size, xPlus.size]).toEqual([1, 1, 1]);

  const avant = await Promise.all(lignes.map(y));
  await lignes[1].getByRole("button", { name: `Retirer un ${seul.nom}` }).click();
  await expect(lignes[1]).toContainText("Retiré");
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(4);
  await expect(page.getByTestId(`ligne-${seul.nom}`)).toBeVisible();
  expect(await Promise.all(lignes.map(y))).toEqual(avant);

  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(lignes[1]).not.toContainText("Retiré");
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(5);
});

test("vrac : la quantité se tape, en préparation puis hors ligne au pointage", async ({
  page,
  api,
  context,
}) => {
  const vrac = await creerEquipement(api, "Câbles", { type: "vrac", quantite_theorique: 60 });
  const presta = await creerPresta(api, [vrac.id]);

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  const prevu = page.getByRole("textbox", { name: `Quantité de ${vrac.nom}` });
  await prevu.fill("20");
  await prevu.press("Enter");
  await expect.poll(async () => (await allocations(api, presta.id))[0].quantite).toBe(20);

  await page.goto(`/prestations/${presta.id}`);
  const etapes = page.getByRole("list", { name: "Étapes" });
  await etapes.getByRole("link", { name: /Pointer la sortie/ }).click();
  const pointe = page.getByRole("textbox", { name: `Nombre pointé de ${vrac.nom}` });
  await expect(pointe).toHaveValue("0");
  await context.setOffline(true);
  await pointe.fill("20");
  await pointe.press("Enter");
  await expect(page.getByText("Tout est pointé.")).toBeVisible();

  // Pointage encore en file : clôturer le perdrait, le bouton attend.
  await page.getByRole("link", { name: presta.nom }).click();
  await expect(etapes.getByRole("link", { name: /Pointer le retour/ })).toContainText("À faire");
  await etapes.getByRole("link", { name: /^Clôturer/ }).click();
  await expect(page.getByText(/1 pointage pas encore envoyé/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Clôturer la prestation" })).toBeDisabled();

  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Clôturer la prestation" })).toBeEnabled({
    timeout: 45_000,
  });
  expect((await allocations(api, presta.id))[0].quantite_sortie).toBe(20);
});

test("fournisseur : la ligne ouvre sa fiche, on y modifie et on y supprime", async ({ page }) => {
  const nom = `Loueur ${randomUUID().slice(0, 8)}`;
  await page.goto("/fournisseurs");
  await page.getByRole("button", { name: "Nouveau" }).click();
  const feuille = page.getByRole("dialog");
  await feuille.getByLabel("Nom", { exact: true }).fill(nom);
  await feuille.getByRole("button", { name: "Enregistrer" }).click();
  await expect(feuille).toHaveCount(0);

  await page.getByRole("button", { name: new RegExp(`^${nom}`) }).click();
  await feuille.getByLabel("Contact").fill("06 00 00 00 00");
  await feuille.getByRole("button", { name: "Enregistrer" }).click();
  await expect(feuille).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(`^${nom}`) })).toContainText("06 00");

  await page.getByRole("button", { name: new RegExp(`^${nom}`) }).click();
  page.once("dialog", (d) => void d.accept());
  await feuille.getByRole("button", { name: "Supprimer le fournisseur" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${nom}`) })).toHaveCount(0);
});
