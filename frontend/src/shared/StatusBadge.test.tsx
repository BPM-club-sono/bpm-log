import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "./StatusBadge";

describe("StatusBadge", () => {
  it("affiche le libellé lisible pour un statut en panne", () => {
    render(<StatusBadge statut="En_Panne" />);
    expect(screen.getByText("En panne")).toBeInTheDocument();
  });

  it("réserve le rouge au matériel cassé : un objet perdu reste neutre", () => {
    const { container, rerender } = render(<StatusBadge statut="En_Panne" />);
    expect(container.firstElementChild?.className).toContain("text-danger-fg");
    rerender(<StatusBadge statut="Perdu" />);
    expect(container.firstElementChild?.className).not.toContain("danger");
  });
});
