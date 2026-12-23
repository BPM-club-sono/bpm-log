import { fireEvent, render as rendre, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import type { Allocation } from "@/lib/types";
import { VisiteNeuve } from "@/test/VisiteNeuve";
import { alloc } from "./allocFactice";
import { ArbrePresta } from "./ArbrePresta";
import { arbrePresta } from "./arbrePresta";

const render = (ui: ReactElement) => rendre(ui, { wrapper: VisiteNeuve });

const kara = (id: number, extra: Partial<Allocation> = {}) =>
  alloc(id, id, {
    equipment_nom: `Kara ${id}`,
    equipment_modele_id: 7,
    equipment_modele_nom: "Kara",
    ...extra,
  });

const caisse = alloc(100, 100, { equipment_nom: "Flight A" });
const dansCaisse = (id: number) => kara(id, { equipment_contenant_id: 100 });

describe("ArbrePresta", () => {
  it("pile repliée par défaut, dépliée au clic", () => {
    render(<ArbrePresta noeuds={arbrePresta([kara(1), kara(2)])} />);
    const pile = screen.getByTestId("pile-Kara");
    const entete = screen.getByRole("button", { name: /^Kara/ });
    expect(entete).toHaveAttribute("aria-expanded", "false");
    expect(pile).toHaveTextContent("2 unités");
    expect(screen.queryByTestId("ligne-Kara 1")).toBeNull();
    fireEvent.click(entete);
    expect(entete).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("ligne-Kara 1")).toBeInTheDocument();
  });

  it("flight replié par défaut, déplié au clic", () => {
    render(<ArbrePresta noeuds={arbrePresta([caisse, alloc(1, 1), alloc(2, 2, { equipment_contenant_id: 100 })])} />);
    const entete = screen.getByRole("button", { name: /Flight A/ });
    expect(entete).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("flight-Flight A")).toHaveTextContent("1 article");
    fireEvent.click(entete);
    expect(entete).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("ligne-eq-2")).toBeInTheDocument();
  });

  it("ouvre de force un flight listé dans ouvertsForces, puis le laisse se replier", () => {
    const noeuds = arbrePresta([caisse, alloc(2, 2, { equipment_contenant_id: 100 })]);
    render(<ArbrePresta noeuds={noeuds} ouvertsForces={new Set([100])} />);
    const entete = screen.getByRole("button", { name: /Flight A/ });
    expect(entete).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(entete);
    expect(entete).toHaveAttribute("aria-expanded", "false");
  });

  it("une pile dans un flight suit la même règle", () => {
    render(<ArbrePresta noeuds={arbrePresta([caisse, dansCaisse(1), dansCaisse(2)])} ouvertsForces={new Set([100])} />);
    expect(screen.getByTestId("pile-Kara")).toBeInTheDocument();
  });

  it("appelle les rendus fournis (droite de ligne, actions de pile, flight)", () => {
    const noeuds = arbrePresta([kara(1), kara(2), alloc(5, 5), caisse, alloc(6, 6, { equipment_contenant_id: 100 })]);
    render(
      <ArbrePresta
        noeuds={noeuds}
        droiteLigne={(a) => <span>droite-{a.id}</span>}
        actionsPile={(p) => <button>actions-{p.nom}</button>}
        resumePile={(p) => `${p.unites.length} sur 9`}
        actionsFlight={(f) => <button>vol-{f.alloc.id}</button>}
      />,
    );
    expect(screen.getByText("droite-5")).toBeInTheDocument();
    expect(screen.getByText("actions-Kara")).toBeInTheDocument();
    expect(screen.getByTestId("pile-Kara")).toHaveTextContent("2 sur 9");
    expect(screen.getByText("vol-100")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Kara/ }));
    expect(screen.getByText("droite-1")).toBeInTheDocument();
  });

  it("badge loueur = trigramme à largeur fixe, « Loc. » sans code", () => {
    const louee = (id: number, code: string | null) =>
      kara(id, {
        equipment_externe: true,
        fournisseur_id: 3,
        fournisseur_nom: "Dushow",
        fournisseur_code: code,
      });
    const { unmount } = render(
      <ArbrePresta noeuds={arbrePresta([louee(1, "DSH"), louee(2, "DSH")])} />,
    );
    const badge = screen.getByTestId("badge-location");
    expect(badge).toHaveTextContent("DSH");
    expect(badge).not.toHaveTextContent("Location");
    expect(badge.className).toContain("w-10");
    unmount();
    render(<ArbrePresta noeuds={arbrePresta([louee(1, null), louee(2, null)])} />);
    expect(screen.getByTestId("badge-location")).toHaveTextContent("Loc.");
  });

  it("affiche les noms courts, garde les testid sur le nom complet", () => {
    const court = (id: number) =>
      kara(id, { equipment_nom_court: `K${id}`, equipment_modele_nom_court: "KR" });
    render(<ArbrePresta noeuds={arbrePresta([court(1), court(2)])} />);
    const pile = screen.getByTestId("pile-Kara");
    expect(pile).toHaveTextContent("KR");
    fireEvent.click(screen.getByRole("button", { name: /^KR/ }));
    expect(screen.getByTestId("ligne-Kara 1")).toHaveTextContent("K1");
    expect(screen.getByTestId("ligne-Kara 1")).not.toHaveTextContent("Kara 1");
  });
});
