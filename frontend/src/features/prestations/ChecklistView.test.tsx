import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Allocation } from "@/lib/types";
import { ChecklistView } from "./ChecklistView";

let seq = 0;
function alloc(extra: Partial<Allocation>): Allocation {
  seq += 1;
  return {
    id: seq,
    presta_id: 1,
    equipment_id: seq,
    quantite: 1,
    quantite_sortie: 0,
    quantite_retournee: 0,
    statut: "Reserve",
    equipment_nom: `Item ${seq}`,
    equipment_barcode: `EXT-00000${seq}`,
    equipment_externe: true,
    ...extra,
  } as Allocation;
}

function monter(allocations: Allocation[], onScan = vi.fn()) {
  render(
    <ChecklistView
      sens="sortie"
      prestaType="Externe"
      allocations={allocations}
      onDelta={vi.fn()}
      onScan={onScan}
    />,
  );
  const champ = screen.getByRole("textbox", { name: "Scanner ou chercher" });
  return { champ, onScan };
}

function taper(champ: HTMLElement, texte: string) {
  fireEvent.change(champ, { target: { value: texte } });
}
function entree(champ: HTMLElement) {
  fireEvent.submit(champ.closest("form") as HTMLFormElement);
}

const adaptateur = () =>
  alloc({
    equipment_nom: "Adapt. A",
    equipment_modele_nom: "Adaptateur PC16 mâle",
    equipment_barcode: "EXT-000101",
  });
const cable = () =>
  alloc({ equipment_nom: "Câble XLR", equipment_modele_nom: "XLR 5m", equipment_barcode: "EXT-000102" });

describe("ChecklistView : barre scanner ou chercher", () => {
  it("filtre par modèle sans accent ni majuscules", () => {
    const { champ } = monter([adaptateur(), cable()]);
    taper(champ, "ADAPTATEUR pc16 male");
    expect(screen.getByText("Adapt. A")).toBeInTheDocument();
    expect(screen.queryByText("Câble XLR")).not.toBeInTheDocument();
  });

  it("message clair quand rien ne correspond, compteur conservé", () => {
    const { champ } = monter([adaptateur(), cable()]);
    taper(champ, "zzz");
    expect(screen.getByText(/Rien ne correspond à « zzz »/)).toBeInTheDocument();
    expect(screen.getByText("2 éléments incomplets")).toBeInTheDocument();
  });

  it("ouvre un flight quand seul un de ses articles correspond", () => {
    const flight = alloc({
      equipment_nom: "Flight A",
      equipment_barcode: "EXT-000200",
    });
    const a = alloc({
      equipment_nom: "Adapt. A",
      equipment_modele_nom: "Adaptateur PC16 mâle",
      equipment_contenant_id: flight.equipment_id,
    });
    const b = alloc({ equipment_nom: "Câble B", equipment_contenant_id: flight.equipment_id });
    const { champ } = monter([flight, a, b]);
    const entete = screen.getByRole("button", { name: /Flight A/ });
    expect(entete).toHaveAttribute("aria-expanded", "false");

    taper(champ, "pc16");
    expect(entete).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Adapt. A")).toBeInTheDocument();
    expect(screen.queryByText("Câble B")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(champ).toHaveValue("");
    expect(entete).toHaveAttribute("aria-expanded", "false");
  });

  it("Entrée sur un code exact : onScan puis barre vidée", () => {
    const { champ, onScan } = monter([adaptateur(), cable()]);
    taper(champ, " ext-000101 ");
    entree(champ);
    expect(onScan).toHaveBeenCalledWith("EXT-000101");
    expect(champ).toHaveValue("");
  });

  it("Entrée sur un texte avec résultats : pas de scan, filtre gardé", () => {
    const { champ, onScan } = monter([adaptateur(), cable()]);
    taper(champ, "xlr");
    entree(champ);
    expect(onScan).not.toHaveBeenCalled();
    expect(champ).toHaveValue("xlr");
  });

  it("Entrée sur un texte sans résultat : onScan puis barre vidée", () => {
    const { champ, onScan } = monter([adaptateur()]);
    taper(champ, "inconnu-1");
    entree(champ);
    expect(onScan).toHaveBeenCalledWith("INCONNU-1");
    expect(champ).toHaveValue("");
  });

  it("se combine avec les chips de loueur", () => {
    const a = alloc({ equipment_nom: "Pied A", fournisseur_id: 1, fournisseur_nom: "Loueur Un" });
    const b = alloc({ equipment_nom: "Pied B", fournisseur_id: 2, fournisseur_nom: "Loueur Deux" });
    const { champ } = monter([a, b]);
    taper(champ, "pied");
    expect(screen.getByText("Pied A")).toBeInTheDocument();
    expect(screen.getByText("Pied B")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Loueur Deux" }));
    expect(screen.queryByText("Pied A")).not.toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("Pied B")).toBeInTheDocument();
  });

  it("Entrée sur un texte masqué par un chip : pas de scan (aucun ajout parasite)", () => {
    const a = alloc({ equipment_nom: "Pied A", fournisseur_id: 1, fournisseur_nom: "Loueur Un" });
    const b = alloc({ equipment_nom: "Pied B", fournisseur_id: 2, fournisseur_nom: "Loueur Deux" });
    const onScan = vi.fn();
    const { champ } = monter([a, b], onScan);
    fireEvent.click(screen.getByRole("button", { name: "Loueur Deux" }));
    taper(champ, "pied a");
    entree(champ);
    expect(onScan).not.toHaveBeenCalled();
  });
});
