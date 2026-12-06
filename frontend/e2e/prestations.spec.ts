import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";

async function creerPresta(
  api: APIRequestContext,
  extra: Record<string, unknown> = {},
): Promise<{ id: number; nom: string }> {
  const res = await api.post("prestations", {
    data: { nom: `Presta ${randomUUID().slice(0, 8)}`, ...extra },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; nom: string };
}

async function nbAllocations(api: APIRequestContext, prestaId: number): Promise<number> {
  const res = await api.get(`prestations/${prestaId}`);
  return ((await res.json()) as { allocations: unknown[] }).allocations.length;
}

test("ajout par modèle : stepper −/+, unités HS exclues", async ({ page, api }) => {
  const modele = await creerModele(api, "MH-100");
  await creerEquipement(api, "MH", { modele_id: modele.id });
  await creerEquipement(api, "MH", { modele_id: modele.id });
  const hs = await creerEquipement(api, "MH HS", {
    modele_id: modele.id,
    statut_actuel: "En_Panne",
  });
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}`);
  // Mode par modèle par défaut.
  await page.getByPlaceholder("Modèle… (MH-100)").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("2 dispo sur 3");

  const plus = ligne.getByRole("button", { name: `Ajouter un ${modele.nom}` });
  await plus.click();
  await expect(ligne).toContainText("1 dans la presta · 1 dispo en plus");
  await plus.click();
  await expect(ligne).toContainText("2 dans la presta · 0 dispo en plus");
  // L'unité HS n'est jamais proposée.
  await expect(plus).toBeDisabled();
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(2);

  await ligne.getByRole("button", { name: `Retirer un ${modele.nom}` }).click();
  await expect(ligne).toContainText("1 dans la presta · 1 dispo en plus");
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(1);

  // Recherche par nom : l'unité HS est listée mais grisée.
  await page.getByRole("button", { name: "Passer à la recherche par nom" }).click();
  await page.getByPlaceholder("Nom ou code-barres…").fill(hs.nom);
  const resultat = page.getByRole("button", { name: new RegExp(hs.nom) });
  await expect(resultat).toContainText("HS");
  await expect(resultat).toBeDisabled();

  // Le mode choisi est mémorisé.
  await page.reload();
  await expect(page.getByPlaceholder("Nom ou code-barres…")).toBeVisible();
});

test("unité déjà prise sur une prestation aux dates qui chevauchent", async ({ page, api }) => {
  const modele = await creerModele(api, "H30V-L250");
  const eq = await creerEquipement(api, "H30V", { modele_id: modele.id });
  const a = await creerPresta(api, { date_debut: "2031-03-01", date_fin: "2031-03-03" });
  const res = await api.post(`prestations/${a.id}/allocations`, {
    data: { equipment_id: eq.id },
  });
  expect(res.status()).toBe(201);
  const b = await creerPresta(api, { date_debut: "2031-03-02" });

  await page.goto(`/prestations/${b.id}`);
  await page.getByPlaceholder("Modèle… (MH-100)").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("0 dispo sur 1");

  await page.getByRole("button", { name: "Passer à la recherche par nom" }).click();
  await page.getByPlaceholder("Nom ou code-barres…").fill(eq.nom);
  const resultat = page.getByRole("button", { name: new RegExp(eq.nom) });
  await expect(resultat).toContainText(`Pris · ${a.nom}`);
  await expect(resultat).toBeDisabled();
});

test("unité tombée en panne après allocation : signalée sur la prestation", async ({
  page,
  api,
}) => {
  const eq = await creerEquipement(api, "Lyre");
  const presta = await creerPresta(api);
  await api.post(`prestations/${presta.id}/allocations`, { data: { equipment_id: eq.id } });
  await api.patch(`equipments/${eq.id}`, { data: { statut_actuel: "En_Panne" } });

  await page.goto(`/prestations/${presta.id}`);
  await expect(page.getByText("1 unité HS dans la prestation")).toBeVisible();
});

test("ajout par modèle désactivé hors ligne", async ({ page, context, api }) => {
  const presta = await creerPresta(api);
  await page.goto(`/prestations/${presta.id}`);
  const champ = page.getByPlaceholder("Modèle… (MH-100)");
  await expect(champ).toBeEnabled();

  await context.setOffline(true);
  await expect(page.getByText("Ajout par modèle disponible en ligne.")).toBeVisible();
  await expect(champ).toBeDisabled();

  await context.setOffline(false);
  await expect(champ).toBeEnabled();
});

test("détail : une pile par modèle et loueur, à la racine comme dans un flight", async ({
  page,
  api,
}) => {
  const modele = await creerModele(api, "MH-100");
  const a = await creerEquipement(api, "MH", { modele_id: modele.id });
  const b = await creerEquipement(api, "MH", { modele_id: modele.id });
  const flight = await creerEquipement(api, "Flight MH", { est_contenant: true });
  const c = await creerEquipement(api, "MH", { modele_id: modele.id, contenant_id: flight.id });
  const d = await creerEquipement(api, "MH", { modele_id: modele.id, contenant_id: flight.id });
  const cable = await creerEquipement(api, "Câble DMX", { contenant_id: flight.id });
  const loueur = `Loueur ${randomUUID().slice(0, 6)}`;
  const loue = await creerEquipement(api, "MH loué", {
    externe: true,
    fournisseur_nom: loueur,
    modele_id: modele.id,
  });
  const presta = await creerPresta(api);
  for (const eq of [a, b, loue]) {
    await api.post(`prestations/${presta.id}/allocations`, { data: { equipment_id: eq.id } });
  }
  await api.post(`prestations/${presta.id}/allocations`, {
    data: { equipment_id: flight.id, inclure_contenu: true },
  });

  await page.goto(`/prestations/${presta.id}`);

  // Racine : 2 unités BPM du modèle = une pile repliée ; la louée reste une ligne à part.
  const piles = page.getByTestId(`pile-${modele.nom}`);
  const racine = piles.first();
  await expect(racine).toContainText("2 unités");
  const entete = racine.getByRole("button", { name: new RegExp(modele.nom) });
  await expect(entete).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(a.nom, { exact: true })).toBeHidden();
  await entete.click();
  await expect(entete).toHaveAttribute("aria-expanded", "true");
  for (const eq of [a, b]) await expect(racine.getByText(eq.nom, { exact: true })).toBeVisible();
  const ligneLouee = page.getByTestId(`ligne-${loue.nom}`);
  await expect(ligneLouee).toContainText("Location");

  // Flight : replié, son contenu suit la même règle (pile + ligne).
  const caisse = page.getByTestId(`flight-${flight.nom}`);
  await expect(caisse).toContainText("3 articles");
  await expect(page.getByText(cable.nom, { exact: true })).toBeHidden();
  await caisse.getByRole("button", { name: new RegExp(flight.nom) }).click();
  await expect(page.getByText(cable.nom, { exact: true })).toBeVisible();
  const pileFlight = caisse.getByTestId(`pile-${modele.nom}`);
  await expect(pileFlight).toContainText("2 unités");
  await expect(caisse.getByText(c.nom, { exact: true })).toBeHidden();
  await pileFlight.getByRole("button", { name: new RegExp(modele.nom) }).click();
  for (const eq of [c, d]) await expect(caisse.getByText(eq.nom, { exact: true })).toBeVisible();
  // Deux piles distinctes : racine et flight.
  await expect(piles).toHaveCount(2);
});

test("ajout par modèle : « − » retire aussi une unité déjà sortie, après confirmation", async ({
  page,
  api,
}) => {
  const modele = await creerModele(api, "MH-200");
  const a = await creerEquipement(api, "MH", { modele_id: modele.id });
  const b = await creerEquipement(api, "MH", { modele_id: modele.id });
  const presta = await creerPresta(api);
  for (const eq of [a, b]) {
    const res = await api.post(`prestations/${presta.id}/allocations`, {
      data: { equipment_id: eq.id },
    });
    expect(res.status()).toBe(201);
  }
  // Les deux unités sortent : plus aucun retrait « libre ».
  const t0 = Date.now();
  const sync = await api.post("sync/batch", {
    data: {
      items: [a, b].map((eq, i) => ({
        uuid_client: randomUUID(),
        type: "presta_check",
        offline_created_at: new Date(t0 + i * 1000).toISOString(),
        payload: { presta_id: presta.id, equipment_id: eq.id, sens: "sortie", delta: 1 },
      })),
    },
  });
  expect(sync.ok()).toBeTruthy();

  await page.goto(`/prestations/${presta.id}`);
  await page.getByPlaceholder("Modèle… (MH-100)").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("2 dans la presta · 0 dispo en plus");
  const moins = ligne.getByRole("button", { name: `Retirer un ${modele.nom}` });
  await expect(moins).toBeEnabled();

  const dialogue = new Promise<string>((resolve) =>
    page.once("dialog", (d) => {
      resolve(d.message());
      void d.accept();
    }),
  );
  await moins.click();
  expect(await dialogue).toContain("déjà reçues ou rangées dans un flight");
  await expect(ligne).toContainText("1 dans la presta · 1 dispo en plus");
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(1);
});

test("clôture : un écart tranché « Perdu » apparaît au rapport", async ({ page, api }) => {
  const eq = await creerEquipement(api, "Enceinte");
  const presta = await creerPresta(api);
  const res = await api.post(`prestations/${presta.id}/allocations`, {
    data: { equipment_id: eq.id },
  });
  expect(res.status()).toBe(201);
  const sync = await api.post("sync/batch", {
    data: {
      items: [
        {
          uuid_client: randomUUID(),
          type: "presta_check",
          offline_created_at: new Date().toISOString(),
          payload: { presta_id: presta.id, equipment_id: eq.id, sens: "sortie", delta: 1 },
        },
      ],
    },
  });
  expect(sync.ok()).toBeTruthy();

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("button", { name: "Clôture" }).click();
  const ligne = page.getByTestId(`ligne-${eq.nom}`);
  await expect(ligne).toContainText("Manquant : 1 / 1");
  await ligne.getByRole("button", { name: "Perdu" }).click();
  await page.getByRole("button", { name: "Clôturer la prestation" }).click();
  await expect(page.getByText("Perdus (1)")).toBeVisible();
  await expect(page.getByTestId(`ligne-${eq.nom}`)).toBeVisible();
});
