import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Repliable } from "./Repliable";

describe("Repliable", () => {
  it("est replié par défaut et ne monte pas le contenu", () => {
    render(
      <Repliable entete="Titre">
        <p>Contenu</p>
      </Repliable>,
    );
    expect(screen.getByRole("button", { name: /Titre/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByText("Contenu")).not.toBeInTheDocument();
  });

  it("s'ouvre et se ferme au clic, en gardant le contenu monté", () => {
    render(
      <Repliable entete="Titre">
        <p>Contenu</p>
      </Repliable>,
    );
    const bouton = screen.getByRole("button", { name: /Titre/ });
    fireEvent.click(bouton);
    expect(bouton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Contenu")).toBeInTheDocument();
    fireEvent.click(bouton);
    expect(bouton).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Contenu")).toBeInTheDocument();
  });

  it("rend le contenu inerte tant qu'il est replié", () => {
    render(
      <Repliable entete="Titre">
        <p>Contenu</p>
      </Repliable>,
    );
    const bouton = screen.getByRole("button", { name: /Titre/ });
    const contenu = document.getElementById(bouton.getAttribute("aria-controls")!);
    expect(contenu).toHaveAttribute("inert");
    fireEvent.click(bouton);
    expect(contenu).not.toHaveAttribute("inert");
    fireEvent.click(bouton);
    expect(contenu).toHaveAttribute("inert");
  });

  it("respecte defautOuvert", () => {
    render(
      <Repliable entete="Titre" defautOuvert>
        <p>Contenu</p>
      </Repliable>,
    );
    expect(screen.getByRole("button", { name: /Titre/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("Contenu")).toBeInTheDocument();
  });

  it("mode contrôlé : l'état vient de l'appelant", () => {
    const onBasculer = vi.fn();
    const { rerender } = render(
      <Repliable entete="Titre" ouvert={false} onBasculer={onBasculer}>
        <p>Contenu</p>
      </Repliable>,
    );
    const bouton = screen.getByRole("button", { name: /Titre/ });
    fireEvent.click(bouton);
    expect(onBasculer).toHaveBeenCalledWith(true);
    expect(bouton).toHaveAttribute("aria-expanded", "false");
    rerender(
      <Repliable entete="Titre" ouvert onBasculer={onBasculer}>
        <p>Contenu</p>
      </Repliable>,
    );
    expect(bouton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Contenu")).toBeInTheDocument();
  });

  it("les actions ne déclenchent pas le pliage", () => {
    function Cas() {
      const [n, setN] = useState(0);
      return (
        <Repliable entete="Titre" actions={<button onClick={() => setN(n + 1)}>Agir {n}</button>}>
          <p>Contenu</p>
        </Repliable>
      );
    }
    render(<Cas />);
    fireEvent.click(screen.getByRole("button", { name: /Agir/ }));
    expect(screen.getByRole("button", { name: /Titre/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
