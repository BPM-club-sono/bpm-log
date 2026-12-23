import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { useFileActions } from "./useFileActions";

const attente = () => {
  let finir!: () => void;
  return { promesse: new Promise<void>((r) => (finir = r)), finir: () => finir() };
};

describe("useFileActions", () => {
  it("aucun compte faux entre la relecture et la remise à zéro, même en retapant pendant", async () => {
    let serveur = 0;
    const relectures = [attente(), attente()];
    let tour = 0;
    const vus: number[] = [];
    const { result } = renderHook(() => {
      const [compte, setCompte] = useState(0);
      const [ecart, setEcart] = useState(0);
      const { envoyer, vues } = useFileActions(compte, {
        recharger: async () => {
          setCompte(serveur); // la donnée neuve arrive avant la fin de la relecture
          await relectures[tour++].promesse;
        },
        finir: () => setEcart(0),
        onErreur: () => {},
      });
      vus.push(vues + ecart);
      return () => {
        setEcart((e) => e + 1);
        envoyer(async () => void (serveur += 1));
      };
    });
    await act(async () => result.current());
    await act(async () => result.current()); // pendant la première relecture
    await act(async () => relectures[0].finir());
    await act(async () => relectures[1].finir());
    expect(vus.at(-1)).toBe(2);
    // Jamais 3, jamais de retour en arrière.
    expect(vus).toEqual([...vus].sort());
    expect(Math.max(...vus)).toBe(2);
  });
});
