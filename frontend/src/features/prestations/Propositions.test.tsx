import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import type { LignePlan, ReferencePlan } from "@/lib/types";
import { Propositions } from "./Propositions";

const reference: ReferencePlan = {
  fournisseur_id: 1,
  fournisseur_nom: "Loueur",
  article_id: 1,
  article_nom: "Angle noir",
  marque: null,
  declinaison_id: null,
  declinaison_code: null,
  declinaison_libelle: null,
  url: null,
  rubrique: null,
  confiance: "sur",
  motif: "code",
  retiree: false,
};

it("en lecture seule, dit la référence retenue en texte, sans boutons radio", () => {
  const ligne = {
    genre: "pont",
    nom: "M29S-C204",
    prevu: 2,
    a_louer: 2,
    bpm: 0,
    bpm_max: 0,
    bpm_parc: 0,
    deja: 0,
    a_ajouter: 0,
    loue: 0,
    modele_id: null,
    loueurs: [],
    reference,
    propositions: [reference, { ...reference, article_id: 2, article_nom: "Angle alu" }],
  } as unknown as LignePlan;
  const { container } = render(
    <MemoryRouter>
      <Propositions
        ligne={ligne}
        catalogueVide={false}
        surlignee={null}
        onSurligner={() => {}}
        onEntree={() => {}}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("radiogroup")).toBeNull();
  expect(screen.getAllByText("Retenue")).toHaveLength(1);
  expect(container.textContent).not.toMatch(/radio_button|check_circle/);
});
