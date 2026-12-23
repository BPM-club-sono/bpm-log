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

  await page.goto(`/prestations/${presta.id}/ajouter`);
  await page.getByPlaceholder("Modèle, nom ou code…").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("2 dispo sur 3");

  const plus = ligne.getByRole("button", { name: `Ajouter un ${modele.nom}` });
  await plus.click();
  await expect(ligne).toContainText("1 dispo en plus");
  await plus.click();
  await expect(ligne).toContainText("0 dispo en plus");
  // L'unité HS n'est jamais proposée.
  await expect(plus).toBeDisabled();
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(2);

  await ligne.getByRole("button", { name: `Retirer un ${modele.nom}` }).click();
  await expect(ligne).toContainText("1 dispo en plus");
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(1);

  // Une unité (même HS) ne figure jamais dans « Flights et objets » : le stepper gère les unités.
  await page.getByPlaceholder("Modèle, nom ou code…").fill(hs.nom);
  await expect(page.getByText("Flights et objets")).toHaveCount(0);

  // Un flight HS est listé mais grisé.
  const flightHs = await creerEquipement(api, "Flight HS", {
    est_contenant: true,
    statut_actuel: "En_Panne",
  });
  await page.getByPlaceholder("Modèle, nom ou code…").fill(flightHs.nom);
  const resultat = page.getByTestId(`objet-${flightHs.nom}`);
  await expect(resultat).toContainText("HS");
  await expect(resultat.getByRole("button", { name: `Ajouter ${flightHs.nom}` })).toBeDisabled();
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

  await page.goto(`/prestations/${b.id}/ajouter`);
  await page.getByPlaceholder("Modèle, nom ou code…").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("0 dispo sur 1");

  await expect(ligne.getByRole("button", { name: `Ajouter un ${modele.nom}` })).toBeDisabled();

  // Un flight pris par la même prestation est signalé, non sélectionnable.
  const flight = await creerEquipement(api, "Caisse", { est_contenant: true });
  const r2 = await api.post(`prestations/${a.id}/allocations`, {
    data: { equipment_id: flight.id },
  });
  expect(r2.status()).toBe(201);
  await page.getByPlaceholder("Modèle, nom ou code…").fill(flight.nom);
  const resultat = page.getByTestId(`objet-${flight.nom}`);
  await expect(resultat).toContainText(`Pris · ${a.nom}`);
  await expect(resultat.getByRole("button", { name: `Ajouter ${flight.nom}` })).toBeDisabled();
});

test("unité tombée en panne après allocation : signalée sur la prestation", async ({
  page,
  api,
}) => {
  const eq = await creerEquipement(api, "Lyre");
  const presta = await creerPresta(api);
  await api.post(`prestations/${presta.id}/allocations`, { data: { equipment_id: eq.id } });
  await api.patch(`equipments/${eq.id}`, { data: { statut_actuel: "En_Panne" } });

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  await expect(page.getByText("1 unité HS dans la prestation")).toBeVisible();
});

test("ajout par modèle désactivé hors ligne", async ({ page, context, api }) => {
  const presta = await creerPresta(api);
  await page.goto(`/prestations/${presta.id}/ajouter`);
  const champ = page.getByPlaceholder("Modèle, nom ou code…");
  await expect(champ).toBeEnabled();

  await context.setOffline(true);
  await expect(page.getByText("Ajout de matériel disponible en ligne.")).toBeVisible();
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

  await page.goto(`/prestations/${presta.id}?mode=materiel`);

  // Racine : 2 unités BPM du modèle = une pile repliée ; la louée reste une ligne à part.
  const piles = page.getByTestId(`pile-${modele.nom}`);
  const racine = piles.first();
  await expect(racine).toContainText("2 unités");
  const entete = racine.getByRole("button", { name: new RegExp(`^${modele.nom}`) });
  await expect(entete).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(a.nom, { exact: true })).toBeHidden();
  await entete.click();
  await expect(entete).toHaveAttribute("aria-expanded", "true");
  for (const eq of [a, b]) await expect(racine.getByText(eq.nom, { exact: true })).toBeVisible();
  const ligneLouee = page.getByTestId(`ligne-${loue.nom}`);
  await expect(ligneLouee.getByTestId("badge-location")).toBeVisible();

  // Flight : replié, son contenu suit la même règle (pile + ligne).
  const caisse = page.getByTestId(`flight-${flight.nom}`);
  await expect(caisse).toContainText("3 articles");
  await expect(page.getByText(cable.nom, { exact: true })).toBeHidden();
  await caisse.getByRole("button", { name: new RegExp(`^${flight.nom}`) }).click();
  await expect(page.getByText(cable.nom, { exact: true })).toBeVisible();
  const pileFlight = caisse.getByTestId(`pile-${modele.nom}`);
  await expect(pileFlight).toContainText("2 unités");
  await expect(caisse.getByText(c.nom, { exact: true })).toBeHidden();
  await pileFlight.getByRole("button", { name: new RegExp(`^${modele.nom}`) }).click();
  for (const eq of [c, d]) await expect(caisse.getByText(eq.nom, { exact: true })).toBeVisible();
  // Deux piles distinctes : racine et flight.
  await expect(piles).toHaveCount(2);

  // Une unité de pile ouvre sa fiche du parc.
  await caisse.getByRole("link", { name: new RegExp(c.nom) }).click();
  await expect(page).toHaveURL(new RegExp(`/inventaire/${c.id}$`));
  await expect(page.getByRole("heading", { name: c.nom })).toBeVisible();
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

  await page.goto(`/prestations/${presta.id}/ajouter`);
  await page.getByPlaceholder("Modèle, nom ou code…").fill(modele.nom);
  const ligne = page.getByTestId(`modele-${modele.nom}`);
  await expect(ligne).toContainText("0 dispo en plus");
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
  await expect(ligne).toContainText("1 dispo en plus");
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
  await page.getByRole("link", { name: /^Clôturer/ }).click();
  const ligne = page.getByTestId(`ligne-${eq.nom}`);
  await expect(ligne).toContainText("Manquant : 1 / 1");
  await ligne.getByRole("button", { name: "Perdu" }).click();
  await page.getByRole("button", { name: "Clôturer la prestation" }).click();
  await expect(page.getByText("Perdus (1)")).toBeVisible();
  await expect(page.getByTestId(`ligne-${eq.nom}`)).toBeVisible();
});

test("barre unique : un flight s'ajoute avec son contenu", async ({ page, api }) => {
  const caisse = await creerEquipement(api, "Caisse lyres", { est_contenant: true });
  const dedans = await creerEquipement(api, "Lyre", { contenant_id: caisse.id });
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}/ajouter`);
  await page.getByPlaceholder("Modèle, nom ou code…").fill(caisse.nom);
  await expect(page.getByText("Flights et objets")).toBeVisible();
  const ligne = page.getByTestId(`objet-${caisse.nom}`);
  await expect(ligne).toContainText("contenu inclus");
  await ligne.getByRole("button", { name: `Ajouter ${caisse.nom}` }).click();
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(2);
  // Le résultat reste sous le doigt : un second geste le retire.
  await expect(ligne.getByRole("button", { name: `Retirer ${caisse.nom}` })).toBeEnabled();
  const res = await api.get(`prestations/${presta.id}`);
  const ids = ((await res.json()) as { allocations: { equipment_id: number }[] }).allocations.map(
    (x) => x.equipment_id,
  );
  expect(ids).toContain(dedans.id);
});

test("barre unique : Entrée sur le code-barres exact d'une unité l'ajoute", async ({
  page,
  api,
}) => {
  const modele = await creerModele(api, "MH-300");
  const u = await creerEquipement(api, "MH", { modele_id: modele.id });
  const presta = await creerPresta(api);

  await page.goto(`/prestations/${presta.id}/ajouter`);
  const champ = page.getByPlaceholder("Modèle, nom ou code…");
  await champ.fill(u.barcode_uid);
  await champ.press("Enter");
  await expect(page.getByText(`« ${u.nom} » ajouté.`)).toBeVisible();
  await expect(champ).toHaveValue("");
  await expect.poll(() => nbAllocations(api, presta.id)).toBe(1);

  // Rescanné : déjà dans la prestation.
  await champ.fill(u.barcode_uid);
  await champ.press("Enter");
  await expect(page.getByText("est déjà dans la prestation.")).toBeVisible();
  expect(await nbAllocations(api, presta.id)).toBe(1);
});

test("barre unique : « Créer « … » » ouvre la modale avec le nom pré-rempli", async ({
  page,
  api,
}) => {
  const presta = await creerPresta(api);
  await page.goto(`/prestations/${presta.id}/ajouter`);
  const champ = page.getByPlaceholder("Modèle, nom ou code…");
  await expect(page.getByText(/Créer «/)).toHaveCount(0);
  await champ.fill("Projecteur inconnu");
  await page.getByRole("button", { name: /Créer « Projecteur inconnu » comme nouvelle fiche/ }).click();
  await expect(page.getByRole("heading", { name: "Nouvelle fiche" })).toBeVisible();
  await expect(page.locator(".fixed input[value='Projecteur inconnu']")).toHaveCount(1);
});

test("noms courts : listes de prestation en nom court, fiches en nom complet, modifiable", async ({
  page,
  api,
}) => {
  const modeleRes = await api.post("modeles", {
    data: { nom: `Armoire 3206 32A tétra ${randomUUID().slice(0, 8)}`, nom_court: "Arm 32A" },
  });
  const modele = (await modeleRes.json()) as { id: number; nom: string };
  const solo = await creerEquipement(api, "Console lumière grandMA DMX", {
    nom_court: "grandMA",
  });
  const unite = await creerEquipement(api, "Armoire unité", {
    modele_id: modele.id,
    nom_court: "Arm 1",
  });
  const unite2 = await creerEquipement(api, "Armoire unité", {
    modele_id: modele.id,
    nom_court: "Arm 2",
  });
  const presta = await creerPresta(api);
  for (const eq of [solo, unite, unite2]) {
    await api.post(`prestations/${presta.id}/allocations`, { data: { equipment_id: eq.id } });
  }

  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  // Ligne seule : nom court ; la pile du modèle : nom court du modèle.
  const ligne = page.getByTestId(`ligne-${solo.nom}`);
  await expect(ligne).toContainText("grandMA");
  await expect(ligne).not.toContainText("Console lumière");
  const pile = page.getByTestId(`pile-${modele.nom}`);
  await expect(pile).toContainText("Arm 32A");
  await expect(pile).not.toContainText("Armoire 3206");
  await pile.getByRole("button").first().click();
  await expect(page.getByTestId(`ligne-${unite.nom}`)).toContainText("Arm 1");

  // La fiche garde le nom complet en titre et montre le nom court.
  await page.goto(`/inventaire/${solo.id}`);
  await expect(page.getByRole("heading", { name: solo.nom })).toBeVisible();
  await expect(page.getByTestId("fiche-nom-court")).toContainText("grandMA");
  await page.goto(`/modeles/${modele.id}`);
  await expect(page.getByRole("heading", { name: modele.nom })).toBeVisible();
  await expect(page.getByTestId("fiche-nom-court")).toContainText("Arm 32A");

  // Modifier le nom court depuis la fiche de l'objet, compteur n/24.
  await page.goto(`/inventaire/${solo.id}`);
  await page.getByRole("button", { name: "Modifier" }).click();
  const champ = page.getByTestId("champ-nom-court");
  await expect(champ).toHaveValue("grandMA");
  await champ.fill("MA3");
  await expect(page.getByTestId("nom-court-compteur")).toHaveText("3/24");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByTestId("fiche-nom-court")).toContainText("MA3");
  await expect
    .poll(async () => ((await (await api.get(`equipments/${solo.id}`)).json()) as { nom_court: string }).nom_court)
    .toBe("MA3");

  // Vider le champ = pas de nom court : la liste retombe sur le nom complet.
  await page.getByRole("button", { name: "Modifier" }).click();
  await page.getByTestId("champ-nom-court").fill("");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByTestId("fiche-nom-court")).toHaveCount(0);
  await page.goto(`/prestations/${presta.id}?mode=materiel`);
  await expect(page.getByTestId(`ligne-${solo.nom}`)).toContainText("Console lumière");
});
