import { randomInt, randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";
import { insererArticle } from "./support/catalogue";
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

/** Série de ponts propre au test : le catalogue et les choix retenus sont communs à tous. */
function serie(): string {
  const lettres = Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26)));
  return `${lettres.join("")}${randomInt(10, 99)}S`;
}

async function creerLoueur(api: APIRequestContext) {
  const res = await api.post("fournisseurs", {
    data: { nom: `Loueur ${randomUUID().slice(0, 8)}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; nom: string };
}

function article(fournisseurId: number, nom: string, description = "") {
  insererArticle(fournisseurId, {
    ref: randomUUID().slice(0, 30),
    url: `https://loueur.example/${randomUUID()}/`,
    nom,
    marque: "Inventée",
    description,
    declinaisons: [],
  });
}

test("choisir au clavier, répartir, ajouter à la prestation, réimporter", async ({ page, api }) => {
  const s = serie();
  const [angle, te, croix] = [`${s}-C204`, `${s}-C301`, `${s}-C302`];
  const loueur = await creerLoueur(api);
  article(loueur.id, `angle ${angle} alu`);
  article(loueur.id, `angle ${angle} noir`);
  article(loueur.id, `té ${s}X noir`, `Références équivalentes : ${te}`);
  article(loueur.id, `croix ${s}X noire`, `Références équivalentes : ${croix}`);
  article(loueur.id, `croix ${s}X alu`, `Références équivalentes : ${croix}`);
  const pont = await creerModele(api, "Pont");
  for (let i = 0; i < 3; i++) await creerEquipement(api, pont.nom, { modele_id: pont.id });
  const presta = await creerPresta(api);
  const ponts = (nom: string, n: number): ObjetMvr[] =>
    Array.from({ length: n }, (_, i) => ({
      balise: "Truss",
      nom,
      uuid: `${nom}-${i}`,
      x: i * 1000,
    }));
  const reste: ObjetMvr[] = [
    ...ponts(angle, 2),
    ...ponts(te, 1),
    ...ponts(croix, 1),
    { balise: "SceneObject", nom: "Haut-parleur", uuid: "S1" },
    { balise: "SceneObject", nom: "Géométrie", uuid: "G1" },
  ];

  await page.goto(`/prestations/${presta.id}`);
  await page.getByRole("link", { name: /Plan Vectorworks/ }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fichierMvr("Soirée.mvr", [...ponts(pont.nom, 4), ...reste]));

  const ligne = (nom: string) => page.locator(`[data-cle$=" ${nom}"]`);
  const propositions = page.getByRole("region", { name: "Propositions" });
  const bilan = page.getByRole("region", { name: "Bilan du plan" });
  await expect(ligne(pont.nom)).toContainText("3 BPM");
  await expect(ligne(pont.nom)).toContainText(/1 à choisir/);
  // Le « sûr » est retenu d'office, le noir d'abord.
  await expect(ligne(angle)).toContainText(`2 ${loueur.nom}`);
  await expect(ligne("Haut-parleur")).toContainText("Indicatif");
  await expect(page.getByText("1 élément de décor non listé.")).toBeVisible();

  // L'écran s'ouvre sur un « à choisir ».
  await ligne(te).click();
  await expect(propositions.getByRole("heading", { name: te })).toBeVisible();
  await expect(propositions.getByRole("radio")).toHaveCount(1);
  await expect(propositions).toContainText("Équivalent, à ne pas mélanger sur un même montage.");
  await expect(propositions.getByRole("radio")).not.toBeChecked();

  // Un « probable » n'est pas surligné d'office : Entrée seule ne retient rien.
  await page.keyboard.press("Enter");
  await expect(ligne(te)).toBeFocused();
  await expect(ligne(te)).toContainText("1 à choisir");
  // Désigné par →, Entrée le retient et passe au « à choisir » suivant.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(ligne(croix)).toBeFocused();
  await expect(ligne(croix)).toHaveAttribute("aria-current", "true");
  await expect(ligne(te)).toContainText(`1 ${loueur.nom}`);
  // → → désigne la seconde sans quitter la liste, Entrée la retient.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(ligne(croix)).toBeFocused();
  const radios = propositions.getByRole("radio");
  await expect(radios.nth(1)).not.toBeChecked();
  await page.keyboard.press("Enter");
  await expect(ligne(croix)).toContainText(`1 ${loueur.nom}`);
  await ligne(croix).click();
  await expect(radios.nth(1)).toBeChecked();

  // Dans le groupe, les flèches parcourent les références et ne changent pas de type.
  await radios.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(0)).toBeFocused();
  await expect(radios.nth(1)).toBeChecked();
  await expect(propositions.getByRole("heading", { name: croix })).toBeVisible();

  // ↑ ↓ changent de type, sans gêner la saisie dans un champ.
  await ligne(angle).click();
  await page.keyboard.press("ArrowDown");
  await expect(ligne(te)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(ligne(angle)).toBeFocused();
  await propositions.getByRole("button", { name: "Chercher dans le catalogue" }).click();
  await page.getByLabel("Rechercher un produit").fill(`té ${s}X`);
  await page.keyboard.press("ArrowDown");
  const resultat = propositions.getByRole("button", { name: new RegExp(`té ${s}X noir`) });
  await resultat.focus();
  await page.keyboard.press("ArrowDown");
  await expect(propositions.getByRole("heading", { name: angle })).toBeVisible();
  await expect(resultat).toBeFocused();
  await page.keyboard.press("Escape");
  const chercher = propositions.getByRole("button", { name: "Chercher dans le catalogue" });
  await expect(chercher).toBeFocused();

  // Sans rien à louer, Entrée passe au suivant sans rien retenir pour tous les plans.
  await ligne(angle).click();
  const choixAutomatique = propositions.getByRole("button", { name: "Choix automatique" });
  await propositions.getByRole("button", { name: "Ignorer ce type" }).click();
  await expect(ligne(angle)).toContainText("Ignoré");
  await expect(ligne(angle)).toBeFocused();
  await propositions.getByRole("button", { name: "Ne plus ignorer" }).click();
  await expect(ligne(angle)).toBeFocused();
  await expect(choixAutomatique).toHaveCount(0);

  // Ligne libre pour la pièce du Parc qui manque.
  await ligne(pont.nom).click();
  await propositions.getByRole("button", { name: "Ligne libre" }).click();
  await page.getByLabel("Loueur de la ligne libre").selectOption({ label: loueur.nom });
  await propositions.getByRole("button", { name: "Prendre" }).click();
  await expect(propositions.getByRole("button", { name: "Ligne libre" })).toBeFocused();
  await expect(ligne(pont.nom)).toContainText(`1 ${loueur.nom}`);
  await expect(bilan).toContainText(`Chez ${loueur.nom}5`);
  await expect(bilan).toContainText("Pièces à choisir0");

  // Répartition : un de moins chez BPM, un de plus à louer.
  await propositions.getByRole("button", { name: "Un de moins chez BPM" }).click();
  await expect(ligne(pont.nom)).toContainText("2 BPM");
  await expect(ligne(pont.nom)).toContainText(`2 ${loueur.nom}`);
  // Le bouton « Répartition automatique » disparaît une fois utilisé : le focus suit.
  await propositions.getByRole("button", { name: "Répartition automatique" }).click();
  await expect(ligne(pont.nom)).toContainText("3 BPM");
  await expect(ligne(pont.nom)).toBeFocused();
  await propositions.getByRole("button", { name: "Un de moins chez BPM" }).click();
  await expect(ligne(pont.nom)).toContainText("2 BPM");
  await page.reload();
  await expect(ligne(pont.nom)).toContainText("2 BPM");

  expect(await nbAllocations(api, presta.id)).toBe(0);
  await page.getByRole("button", { name: "Ajouter 2 objets à la prestation" }).click();
  await expect(page.getByText("2 objets ajoutés à la prestation.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rien à ajouter" })).toBeDisabled();
  expect(await nbAllocations(api, presta.id)).toBe(2);

  // Même quantité de ponts : la répartition tient. Les tés, eux, ont changé.
  const remplacer = page.locator('input[type="file"]');
  await remplacer.setInputFiles(
    fichierMvr("Soirée v2.mvr", [...ponts(pont.nom, 4), ...reste, ...ponts(angle, 3).slice(2)]),
  );
  await expect(page.getByText("Soirée v2.mvr")).toBeVisible();
  await expect(page.getByRole("region", { name: "Changements du plan" })).toContainText("1 ajouté");
  await expect(ligne(pont.nom)).toContainText("2 BPM");
  await expect(ligne(angle)).toContainText(`3 ${loueur.nom}`);
  await expect(ligne(pont.nom)).not.toContainText("Répartition recalculée");

  await remplacer.setInputFiles(fichierMvr("Soirée v3.mvr", [...ponts(pont.nom, 5), ...reste]));
  await expect(page.getByText("Soirée v3.mvr")).toBeVisible();
  await expect(ligne(pont.nom)).toContainText("Répartition recalculée");
  await expect(ligne(pont.nom)).toContainText("3 BPM");
  expect(await nbAllocations(api, presta.id)).toBe(2);
});

test("rien à louer : Entrée passe au suivant sans rien retenir", async ({ page, api }) => {
  const s = serie();
  const [angle, te] = [`${s}-C204`, `${s}-C301`];
  const loueur = await creerLoueur(api);
  article(loueur.id, `angle ${angle} noir`);
  const modele = await creerModele(api, angle);
  await creerEquipement(api, angle, { modele_id: modele.id });
  const presta = await creerPresta(api);
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: {
      fichier: fichierMvr("p.mvr", [
        { balise: "Truss", nom: angle, uuid: "A" },
        { balise: "Truss", nom: te, uuid: "B" },
      ]),
    },
  });
  await api.put(`prestations/${presta.id}/plan/correspondances`, {
    data: { genre: "pont", nom: angle, modele_id: modele.id },
  });
  const ecritures: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT") ecritures.push(r.url());
  });
  await page.goto(`/prestations/${presta.id}/plan`);
  const ligne = (nom: string) => page.locator(`[data-cle$=" ${nom}"]`);
  await ligne(angle).click();
  await expect(ligne(angle)).toContainText("1 BPM");
  await page.keyboard.press("Enter");
  await expect(ligne(te)).toBeFocused();
  await page.waitForLoadState("networkidle");
  expect(ecritures).toEqual([]);
});

test("une réponse en retard ne fait pas revenir un plan retiré", async ({ page, api }) => {
  const loueur = await creerLoueur(api);
  const presta = await creerPresta(api);
  const nom = `ACME ${randomUUID().slice(0, 8)}`;
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: { fichier: fichierMvr("p.mvr", [{ balise: "Fixture", nom, uuid: "A" }]) },
  });
  let lacher = () => {};
  const retenue = new Promise<void>((resolve) => (lacher = resolve));
  await page.route("**/plan/correspondances", async (route) => {
    // Le serveur répond tout de suite ; c'est la réponse qui traîne.
    const reponse = await route.fetch();
    await retenue;
    await route.fulfill({ response: reponse });
  });
  page.on("dialog", (d) => void d.accept());
  await page.goto(`/prestations/${presta.id}/plan`);
  const propositions = page.getByRole("region", { name: "Propositions" });
  await propositions.getByRole("button", { name: "Ligne libre" }).click();
  await page.getByLabel("Loueur de la ligne libre").selectOption({ label: loueur.nom });
  await propositions.getByRole("button", { name: "Prendre" }).click();
  const retire = page.waitForResponse((r) => r.request().method() === "DELETE");
  await page.getByRole("button", { name: "Retirer" }).click();
  // Le temps qu'un retrait parti tout de suite aboutisse avant la réponse retenue.
  await page.waitForTimeout(500);
  lacher();
  await retire;
  await expect(page.getByText("Déposer un plan MVR")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Déposer un plan MVR")).toBeVisible();
  await expect(page.getByRole("region", { name: "Propositions" })).toHaveCount(0);
});

test("associer un modèle du Parc, ignorer un type, filtrer les « à choisir »", async ({
  page,
  api,
}) => {
  const lyre = await creerModele(api, "Lyre");
  await creerEquipement(api, lyre.nom, { modele_id: lyre.id });
  const presta = await creerPresta(api);
  const acme = `ACME ${randomUUID().slice(0, 8)}`;
  const autre = `ZED ${randomUUID().slice(0, 8)}`;
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: {
      fichier: fichierMvr("p.mvr", [
        { balise: "Fixture", nom: acme, uuid: "F1" },
        { balise: "Fixture", nom: autre, uuid: "F2" },
      ]),
    },
  });
  await page.goto(`/prestations/${presta.id}/plan`);
  const ligne = (nom: string) => page.locator(`[data-cle$=" ${nom}"]`);
  const propositions = page.getByRole("region", { name: "Propositions" });
  const filtre = page.getByRole("button", { name: /^À choisir/ });
  await filtre.click();
  await expect(filtre).toContainText("À choisir · 2");

  await ligne(acme).click();
  await propositions.getByRole("button", { name: "Associer un modèle du Parc" }).click();
  await page.getByLabel("Modèle", { exact: true }).fill(lyre.nom);
  await propositions.getByRole("button", { name: lyre.nom, exact: true }).click();
  await expect(ligne(acme)).toContainText("1 BPM");
  await expect(filtre).toContainText("À choisir · 1");

  await ligne(autre).click();
  await propositions.getByRole("button", { name: "Ignorer ce type" }).click();
  await expect(ligne(autre)).toContainText("Ignoré");
  await expect(page.getByText("Tout est choisi.")).toBeVisible();
  await propositions.getByRole("button", { name: "Ne plus ignorer" }).click();
  await expect(ligne(autre)).toContainText("1 à choisir");
});

test("choisir, ouvrir la demande au loueur, la copier et l'imprimer", async ({
  page,
  api,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const s = serie();
  const [angle, te] = [`${s}-C204`, `${s}-C301`];
  const loueur = await creerLoueur(api);
  article(loueur.id, `angle ${angle} noir`);
  const presta = await creerPresta(api);
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: {
      fichier: fichierMvr("p.mvr", [
        { balise: "Truss", nom: angle, uuid: "A" },
        { balise: "Truss", nom: angle, uuid: "B", x: 1000 },
        { balise: "Truss", nom: te, uuid: "C" },
      ]),
    },
  });

  await page.goto(`/prestations/${presta.id}/plan`);
  const demandes = page.getByRole("navigation", { name: "Demandes de devis" });
  await demandes.getByRole("link", { name: `Demande à ${loueur.nom}` }).click();
  const feuille = page.getByRole("article", { name: "Demande de devis" });
  await expect(feuille.getByRole("row", { name: new RegExp(`2 angle ${angle} noir`) })).toBeVisible();
  await expect(page.getByText("Demande incomplète : 1 pièce encore à choisir.")).toBeVisible();

  await page.getByRole("link", { name: "Revenir choisir" }).click();
  await page.locator(`[data-cle$=" ${te}"]`).click();
  const propositions = page.getByRole("region", { name: "Propositions" });
  await propositions.getByRole("button", { name: "Ligne libre" }).click();
  await page.getByLabel("Loueur de la ligne libre").selectOption({ label: loueur.nom });
  await propositions.getByRole("button", { name: "Prendre" }).click();
  await expect(page.getByText("Tout est choisi.")).toBeVisible();
  await demandes.getByRole("link", { name: `Demande à ${loueur.nom}` }).click();
  await expect(page.getByText(/Demande incomplète/)).toHaveCount(0);

  await page.getByLabel("Lieu").fill("Gymnase");
  await page.getByRole("button", { name: "Copier le texte" }).click();
  await expect(page.getByText("Texte copié.")).toBeVisible();
  const texte = await page.evaluate(() => navigator.clipboard.readText());
  expect(texte).toContain(`Objet : Demande de devis location : ${presta.nom}, à partir du 31`);
  expect(texte).toContain("Lieu : Gymnase\n");
  expect(texte).toContain(`- 2 × angle ${angle} noir\n  https://loueur.example/`);
  expect(texte).toContain(`- 1 × ${te} (structure)`);
  expect(texte).not.toContain("@");

  // Sur le papier : la feuille seule, noir sur blanc.
  await page.emulateMedia({ media: "print" });
  await expect(feuille).toBeVisible();
  await expect(page.getByRole("button", { name: "Copier le texte" })).toBeHidden();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByLabel("Lieu")).toBeHidden();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(feuille).toHaveCSS("color", "rgb(0, 0, 0)");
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

test("les propositions restent à côté de la liste", async ({ page, api }) => {
  const presta = await creerPresta(api);
  await api.put(`prestations/${presta.id}/plan`, {
    multipart: {
      fichier: fichierMvr("p.mvr", [{ balise: "Truss", nom: "Inconnu", uuid: "A" }]),
    },
  });
  const propositions = page.getByRole("region", { name: "Propositions" });
  const ligne = page.getByRole("listitem").filter({ hasText: "Inconnu" });

  await page.goto(`/prestations/${presta.id}/plan`);
  await expect(ligne).toBeVisible();
  const [p, l] = [(await propositions.boundingBox())!, (await ligne.boundingBox())!];
  expect(p.x).toBeGreaterThan(l.x + l.width);
  expect(p.width).toBeGreaterThan(400);
});

test.describe("la structure en 3D", () => {
  /** Un type au milieu de la structure, les autres à ses côtés, tous sans modèle 3D. */
  async function preparer(api: APIRequestContext) {
    const presta = await creerPresta(api);
    const objets: ObjetMvr[] = [
      { balise: "Truss", nom: "AA-gauche", uuid: "G", x: -600 },
      ...Array.from({ length: 14 }, (_, i): ObjetMvr => {
        return { balise: "Truss", nom: `Droite ${i}`, uuid: `D${i}`, x: 600 };
      }),
      { balise: "Fixture", nom: "ZZ-milieu", uuid: "M" },
    ];
    await api.put(`prestations/${presta.id}/plan`, {
      multipart: { fichier: fichierMvr("p.mvr", objets) },
    });
    return presta;
  }

  test("la liste montre ses pièces dans la structure, et la structure sa ligne", async ({
    page,
    api,
  }) => {
    const presta = await preparer(api);
    await page.goto(`/prestations/${presta.id}/plan`);
    const structure = page.getByRole("region", { name: "Structure", exact: true });
    const toile = structure.locator("canvas");
    const ligne = (nom: string) => page.locator(`[data-cle$=" ${nom}"]`);
    const propositions = page.getByRole("region", { name: "Propositions" });
    await expect(toile).toBeVisible();

    await ligne("Droite 0").click();
    await expect(structure).toContainText("Droite 0 · 1 pièce repérée");
    await page.mouse.move(0, 0);
    const avant = await toile.screenshot();
    await ligne("AA-gauche").click();
    await expect(structure).toContainText("AA-gauche · 1 pièce repérée");
    await expect(structure).toContainText("Sans modèle 3D dans le fichier");
    await page.mouse.move(0, 0);
    await expect.poll(async () => avant.equals(await toile.screenshot())).toBe(false);
    await expect(ligne("ZZ-milieu")).not.toBeInViewport();

    // La pièce du milieu, dans la structure : sa ligne s'ouvre et vient à l'écran.
    await toile.click();
    await expect(ligne("ZZ-milieu")).toHaveAttribute("aria-current", "true");
    await expect(ligne("ZZ-milieu")).toBeInViewport({ ratio: 1 });
    await expect(propositions.getByRole("heading", { name: "ZZ-milieu" })).toBeVisible();
    // Et le clavier repart de là.
    await page.keyboard.press("ArrowUp");
    await expect(ligne("Droite 9")).toBeFocused();

    // Tourner la vue n'est pas choisir ; « Recadrer » la remet en place.
    await page.mouse.move(0, 0);
    const cadree = await toile.screenshot();
    const { x, y, width, height } = (await toile.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 90, y + height / 2 + 30, { steps: 4 });
    await page.mouse.up();
    await expect(ligne("Droite 9")).toHaveAttribute("aria-current", "true");
    await page.mouse.move(0, 0);
    await expect.poll(async () => cadree.equals(await toile.screenshot())).toBe(false);
    await structure.getByRole("button", { name: "Recadrer" }).click();
    await page.mouse.move(0, 0);
    await expect.poll(async () => cadree.equals(await toile.screenshot())).toBe(true);
  });

  test("sans WebGL, une phrase et le reste de l'écran", async ({ page, api }) => {
    const presta = await preparer(api);
    const charges: string[] = [];
    page.on("request", (r) => {
      if (/moteur3d|plan\/scene/.test(r.url())) charges.push(r.url());
    });
    await page.addInitScript(() => {
      const origine = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
        return type.startsWith("webgl") ? null : origine.call(this, type as "2d");
      } as typeof origine;
    });
    await page.goto(`/prestations/${presta.id}/plan`);
    await expect(page.getByText("Ce navigateur n'affiche pas la 3D")).toBeVisible();
    await page.locator('[data-cle$=" Droite 0"]').click();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('[data-cle$=" Droite 1"]')).toBeFocused();
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(charges).toEqual([]);
  });

  test("un chargement raté se dit et se relance", async ({ page, api }) => {
    const presta = await preparer(api);
    await page.route("**/plan/scene", (route) => route.abort());
    await page.goto(`/prestations/${presta.id}/plan`);
    await expect(page.getByText("La structure n'a pas pu se charger.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Propositions" })).toBeVisible();
    await page.unroute("**/plan/scene");
    await page.getByRole("button", { name: "Réessayer" }).click();
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("ni la 3D ni ses données n'entrent dans les caches hors ligne", async ({ page, api }) => {
    const presta = await preparer(api);
    const moteurs: string[] = [];
    page.on("request", (r) => {
      if (/moteur3d-.*\.js/.test(r.url())) moteurs.push(r.url());
    });
    await page.goto(`/prestations/${presta.id}/plan`);
    // Une fois que le service worker tient la page, tout passe par lui.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect(page.locator("canvas")).toBeVisible();
    expect(moteurs.length).toBeGreaterThan(0);

    const caches_ = await page.evaluate(async () => {
      const lus = [];
      for (const nom of await caches.keys()) {
        for (const requete of await (await caches.open(nom)).keys()) {
          const js = new URL(requete.url).pathname.endsWith(".js");
          const texte = js ? await (await caches.match(requete))!.text() : "";
          lus.push({ url: requete.url, three: texte.includes("WebGLRenderer") });
        }
      }
      return lus;
    });
    const urls = caches_.map((c) => c.url);
    expect(urls.filter((u) => u.includes("PlanPage"))).toHaveLength(1);
    expect(urls.filter((u) => u.endsWith(`/prestations/${presta.id}/plan`))).toHaveLength(1);
    expect(urls.filter((u) => u.includes("/plan/scene"))).toEqual([]);
    expect(caches_.filter((c) => c.three || c.url.includes("moteur3d"))).toEqual([]);
  });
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
      if (/\/api\/prestations\/\d+\/plan|moteur3d/.test(r.url())) appelsPlan.push(r.url());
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
