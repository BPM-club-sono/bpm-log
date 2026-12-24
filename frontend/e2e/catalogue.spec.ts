import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { creerEquipement, creerModele, expect, test } from "./fixtures";
import { insererArticle } from "./support/catalogue";

async function preparer(api: APIRequestContext) {
  const suffixe = randomUUID().slice(0, 8);
  const res = await api.post("fournisseurs", { data: { nom: `Loueur ${suffixe}` } });
  expect(res.status()).toBe(201);
  const fournisseur = (await res.json()) as { id: number; nom: string };
  const patch = await api.patch(`fournisseurs/${fournisseur.id}`, {
    data: { catalogue: "impact" },
  });
  expect(patch.ok()).toBeTruthy();
  const article = {
    ref: suffixe,
    url: `https://exemple.example/produits/${suffixe}/`,
    nom: `Poutre inventée ${suffixe}`,
    marque: "Marque Test",
    description: "Pièce qui n'existe pas.",
    declinaisons: [[`TST-${suffixe}-L050`, "0,50 m"]] as [string, string][],
  };
  insererArticle(fournisseur.id, article);
  return { fournisseur, article };
}

test("chercher un produit, créer son modèle, le retrouver sur la fiche", async ({
  page,
  api,
}) => {
  const { fournisseur, article } = await preparer(api);

  await page.goto("/fournisseurs");
  await page.getByRole("link", { name: `Catalogue ${fournisseur.nom}` }).click();
  await expect(page.getByTestId("etat-catalogue")).toContainText("1 produit");
  // Réglage éteint : le bouton est là, inactif, et l'écran dit pourquoi.
  await expect(page.getByRole("button", { name: "Mettre à jour" })).toBeDisabled();
  await expect(page.getByTestId("etat-catalogue")).toContainText("CATALOGUE_SYNC");

  await page.getByRole("searchbox", { name: "Rechercher un produit" }).fill("poutre inventee");
  await page.getByRole("button", { name: new RegExp(article.nom) }).click();
  const fiche = page.getByRole("dialog", { name: "Produit" });
  const site = fiche.getByRole("link", { name: `Voir chez ${fournisseur.nom}` });
  await expect(site).toHaveAttribute("href", article.url);
  await expect(site).toHaveAttribute("rel", "noopener noreferrer");
  await fiche.getByRole("button", { name: "Créer le modèle" }).click();

  await expect(page).toHaveURL(/\/modeles\/\d+$/);
  await expect(page.getByRole("heading", { name: article.nom })).toBeVisible();
  await expect(page.getByText(article.description)).toBeVisible();
  const modeleId = Number(page.url().split("/").pop());

  const eq = await creerEquipement(api, "Poutre du Parc", { modele_id: modeleId });
  await page.goto(`/inventaire/${eq.id}`);
  const lien = page.getByRole("link", { name: new RegExp(`Voir chez ${fournisseur.nom}`) });
  await expect(lien).toHaveAttribute("href", article.url);
  await expect(lien).toHaveAttribute("target", "_blank");
});

test("lier un modèle à une déclinaison depuis la fiche, puis hors ligne", async ({
  page,
  api,
  context,
}) => {
  const { fournisseur, article } = await preparer(api);
  const modele = await creerModele(api, "À lier");
  const eq = await creerEquipement(api, "Unité à lier", { modele_id: modele.id });

  await page.goto(`/inventaire/${eq.id}`);
  await page.getByRole("button", { name: "Lier à un produit" }).click();
  const feuille = page.getByRole("dialog", { name: "Lier à un produit" });
  await feuille
    .getByRole("searchbox", { name: "Rechercher un produit" })
    .fill(article.declinaisons[0][0]);
  await feuille.getByRole("button", { name: new RegExp(article.nom) }).click();
  await feuille
    .getByLabel("Déclinaison")
    .selectOption({ label: `0,50 m (${article.declinaisons[0][0]})` });
  await feuille.getByRole("button", { name: "Lier", exact: true }).click();

  const lien = page.getByRole("link", { name: new RegExp(`Voir chez ${fournisseur.nom}`) });
  await expect(lien).toContainText("0,50 m");

  await context.setOffline(true);
  await expect(page.getByRole("button", { name: `Délier de ${fournisseur.nom}` })).toBeHidden();
  await expect(page.getByRole("button", { name: "Déclarer une panne" })).toBeVisible();
  await context.setOffline(false);

  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: `Délier de ${fournisseur.nom}` }).click();
  await expect(page.getByRole("button", { name: "Lier à un produit" })).toBeVisible();
});
