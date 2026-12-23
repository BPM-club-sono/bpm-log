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

async function creerCategorie(api: APIRequestContext, nom: string) {
  const res = await api.post("categories", { data: { nom } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; nom: string };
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

test("chercher dans la liste : ce qui est là d'abord, puis ce que le parc peut ajouter", async ({
  page,
  api,
  context,
}) => {
  const s = randomUUID().slice(0, 6);
  const [prevu, absent] = [await creerModele(api, `Spot ${s}`), await creerModele(api, `Wash ${s}`)];
  const u1 = await creerEquipement(api, "Spot", { modele_id: prevu.id });
  await creerEquipement(api, "Spot", { modele_id: prevu.id });
  await creerEquipement(api, "Wash", { modele_id: absent.id });
  const presta = await creerPresta(api, [u1.id]);

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  const champ = page.getByPlaceholder("Modèle, nom ou code…");
  const la = page.locator("section").filter({ hasText: "Dans la prestation" });
  const ajout = page.locator("section").filter({ hasText: "À ajouter depuis le parc" });

  // Déjà là : une seule ligne, dosable sur place, et rien en double dessous.
  await champ.fill(prevu.nom);
  const ligne = la.getByTestId(`ligne-${u1.nom}`);
  await expect(ligne).toBeVisible();
  await expect(ajout.getByText("Rien d'autre au parc.")).toBeVisible();
  await ligne.getByRole("button", { name: /^Ajouter un / }).click();
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(2);
  await expect(la.getByTestId(`pile-${prevu.nom}`)).toContainText("2 unités");

  // Absent : c'est dit, et le + du parc ne fait pas sauter la ligne.
  await champ.fill(absent.nom);
  await expect(la.getByText("Pas dans la prestation.")).toBeVisible();
  const offre = ajout.getByTestId(`modele-${absent.nom}`);
  await page.waitForTimeout(400);
  const avant = await y(offre);
  await offre.getByRole("button", { name: `Ajouter un ${absent.nom}` }).click();
  await expect(offre).toContainText("0 dispo en plus");
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(3);
  await page.waitForTimeout(400);
  expect(await y(offre)).toBe(avant);
  await expect(la.getByText("Ajouté, juste en dessous.")).toBeVisible();

  // Recherche effacée : tout est dans la liste. Hors ligne, on cherche encore dedans.
  await champ.fill("");
  await expect(page.getByText("3 objets", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await champ.fill(absent.nom);
  await expect(la.getByTestId(/^ligne-Wash/)).toBeVisible();
  await expect(ajout.getByText("Ajout de matériel disponible en ligne.")).toBeVisible();
});

test("filtrer la liste : catégorie et état, gardés au retour d'une fiche et hors ligne", async ({
  page,
  api,
  context,
}) => {
  const s = randomUUID().slice(0, 6);
  const cat = await creerCategorie(api, `Lum ${s}`);
  const modele = await creerModele(api, "Lyre");
  await api.patch(`modeles/${modele.id}`, { data: { categorie_id: cat.id } });
  const lyre = await creerEquipement(api, "Lyre", { modele_id: modele.id });
  const micro = await creerEquipement(api, "Micro");
  const presta = await creerPresta(api, [lyre.id, micro.id]);
  await api.patch(`equipments/${micro.id}`, { data: { statut_actuel: "En_Panne" } });

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  await expect(page.getByRole("heading", { name: `${cat.nom} · 1` })).toBeVisible();
  const lignes = [page.getByTestId(`ligne-${lyre.nom}`), page.getByTestId(`ligne-${micro.nom}`)];
  const menu = page.getByRole("dialog", { name: "Filtrer la liste" });

  // Le bandeau pose le filtre HS, qui se retire sur la page.
  await page.getByText("1 unité HS à remplacer").click();
  await expect(lignes[0]).toHaveCount(0);
  await expect(lignes[1]).toBeVisible();
  await expect(page.getByText("1 objet masqué par le filtre. Tout voir")).toBeVisible();
  await page.getByRole("button", { name: "Retirer le filtre HS" }).click();
  await expect(lignes[0]).toBeVisible();

  await page.getByRole("button", { name: "Filtrer" }).click();
  await menu.getByRole("button", { name: cat.nom }).click();
  await menu.getByRole("button", { name: "Voir 1 objet" }).click();
  await expect(menu).toHaveCount(0);
  await expect(lignes[0]).toBeVisible();
  await expect(lignes[1]).toHaveCount(0);
  await lignes[0].getByRole("link").click();
  await expect(page.getByRole("heading", { name: lyre.nom })).toBeVisible();
  await page.goBack();
  await expect(lignes[0]).toBeVisible();
  await expect(lignes[1]).toHaveCount(0);

  // Hors ligne, le menu marche encore. Les deux filtres ensemble ne gardent rien.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(lignes[0]).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Filtrer, 1 filtre actif" }).click();
  await menu.getByRole("button", { name: /^HS/ }).click();
  await menu.getByRole("button", { name: "Aucun objet" }).click();
  await page.getByRole("button", { name: "2 objets masqués par le filtre. Tout voir" }).click();
  await expect(lignes[0]).toBeVisible();
  await expect(lignes[1]).toBeVisible();
});

test("filtrer l'ajout : ce qu'on vient d'ajouter reste sous le doigt", async ({ page, api }) => {
  const s = randomUUID().slice(0, 6);
  const cat = await creerCategorie(api, `Son ${s}`);
  const modele = async (nom: string) => {
    const m = await creerModele(api, nom);
    await api.patch(`modeles/${m.id}`, { data: { categorie_id: cat.id } });
    return { ...m, unite: await creerEquipement(api, nom, { modele_id: m.id }) };
  };
  const libre = await modele("Console");
  const enPanne = await modele("Ampli");
  await api.patch(`equipments/${enPanne.unite.id}`, { data: { statut_actuel: "En_Panne" } });
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}/ajouter`);
  const ligne = (nom: string) => page.getByTestId(`modele-${nom}`);
  const menu = page.getByRole("dialog", { name: "Filtrer le parc" });
  await page.getByRole("button", { name: "Filtrer" }).click();
  await menu.getByRole("button", { name: cat.nom }).click();
  await expect(menu.getByRole("button", { name: "Voir 2 résultats" })).toBeVisible();
  await menu.getByRole("button", { name: /^Disponible/ }).click();
  await menu.getByRole("button", { name: "Voir 1 résultat" }).click();
  await expect(ligne(libre.nom)).toBeVisible();
  await expect(ligne(enPanne.nom)).toHaveCount(0);

  await ligne(libre.nom).getByRole("button", { name: `Ajouter un ${libre.nom}` }).click();
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(1);
  // Plus « disponible », mais on peut encore changer d'avis sans la chercher.
  await ligne(libre.nom).getByRole("button", { name: `Retirer un ${libre.nom}` }).click();
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(0);
});

test("ajouter : le matériel de BPM d'abord, puis celui d'un loueur", async ({ page, api }) => {
  const s = randomUUID().slice(0, 6);
  const loueur = `Loueur ${s}`;
  const m = await creerModele(api, `Wash ${s}`);
  await creerEquipement(api, "Wash", { modele_id: m.id });
  await creerEquipement(api, "Wash loc", {
    modele_id: m.id,
    externe: true,
    fournisseur_nom: loueur,
  });
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}/ajouter`);
  const bpm = page.getByTestId(`modele-${m.nom}`);
  const loue = page.getByTestId(`modele-${m.nom} · ${loueur}`);
  await expect(bpm).toBeVisible();
  await expect(loue).toHaveCount(0);
  await page.getByLabel("Chercher du matériel à ajouter").fill(m.nom);
  await page.getByRole("button", { name: "1 résultat chez un autre fournisseur" }).click();
  await expect(loue).toBeVisible();
  await page.getByRole("button", { name: "Filtrer" }).click();
  const menu = page.getByRole("dialog", { name: "Filtrer le parc" });
  await menu.getByRole("button", { name: loueur }).click();
  await menu.getByRole("button", { name: "Voir 1 résultat" }).click();
  await expect(bpm).toHaveCount(0);

  // La liste, elle, montre le loué sans rien demander.
  await loue.getByRole("button", { name: /^Ajouter/ }).click();
  await expect.poll(async () => (await allocations(api, presta.id)).length).toBe(1);
  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  await expect(page.getByTestId(/^ligne-Wash loc/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Retirer le filtre/ })).toHaveCount(0);
});

test("lot : la quantité se tape, en préparation puis hors ligne au pointage", async ({
  page,
  api,
  context,
}) => {
  const lot = await creerEquipement(api, "Câbles", { quantite: { depart: 60 } });
  const presta = await creerPresta(api, [lot.id]);

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  const prevu = page.getByRole("textbox", { name: `Quantité de ${lot.nom}` });
  await prevu.fill("20");
  await prevu.press("Enter");
  await expect.poll(async () => (await allocations(api, presta.id))[0].quantite).toBe(20);

  await page.goto(`/prestations/${presta.id}`);
  const etapes = page.getByRole("list", { name: "Étapes" });
  await etapes.getByRole("link", { name: /Pointer la sortie/ }).click();
  const pointe = page.getByRole("textbox", { name: `Nombre pointé de ${lot.nom}` });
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
