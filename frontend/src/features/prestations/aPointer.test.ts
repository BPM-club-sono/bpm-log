import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aPointer } from "./aPointer";

const p = (
  id: number,
  date_debut: string | null,
  date_fin: string | null,
  statut: "Ebauche" | "En_cours" | "Terminee" = "Ebauche",
) => ({ id, date_debut, date_fin, statut });

describe("aPointer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22));
  });
  afterEach(() => vi.useRealTimers());

  it("met la prestation du jour devant, puis celle dont on attend le retour", () => {
    const liste = [
      p(1, "2027-01-15", "2027-01-16"),
      p(2, "2026-12-18", "2026-12-19", "En_cours"),
      p(3, "2026-12-21", "2026-12-23", "En_cours"),
      p(4, null, null),
    ];
    expect(aPointer(liste, 4).map((x) => x.id)).toEqual([3, 2, 1, 4]);
  });

  it("ignore les prestations clôturées et limite la liste", () => {
    const liste = [
      p(1, "2026-12-22", null, "Terminee"),
      p(2, "2026-12-23", null),
      p(3, "2026-12-24", null),
      p(4, "2026-12-25", null),
    ];
    expect(aPointer(liste).map((x) => x.id)).toEqual([2, 3]);
  });
});
