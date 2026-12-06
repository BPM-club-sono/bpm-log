import { randomUUID } from "node:crypto";
import { creerEquipement, expect, test } from "./fixtures";

test("le Parc trouve un équipement accentué sans accents ni majuscules, mots dans le désordre", async ({
  page,
  api,
}) => {
  const sfx = randomUUID().slice(0, 8);
  const eq = await creerEquipement(api, `Adaptateur PC16 mâle ${sfx} / 1 × Powercon`);

  await page.goto("/inventaire");
  const champ = page.getByPlaceholder("Nom, code-barres ou modèle…");
  await champ.fill(`POWERCON male pc16 ${sfx}`);
  await expect(page.getByText(eq.nom, { exact: false }).first()).toBeVisible();

  await champ.fill(`${sfx} introuvable`);
  await expect(page.getByText(eq.nom, { exact: false })).toHaveCount(0);
});
