import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { NomCourtField } from "./NomCourtField";

function Hote() {
  const [v, setV] = useState("");
  return <NomCourtField value={v} onChange={setV} className="x" />;
}

describe("NomCourtField", () => {
  it("affiche le compteur et plafonne à 24", () => {
    render(<Hote />);
    expect(screen.getByTestId("nom-court-compteur").textContent).toBe("0/24");
    const input = screen.getByTestId("champ-nom-court") as HTMLInputElement;
    expect(input.maxLength).toBe(24);
    fireEvent.change(input, { target: { value: "grandMA" } });
    expect(screen.getByTestId("nom-court-compteur").textContent).toBe("7/24");
  });
});
