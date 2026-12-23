import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { alloc } from "./allocFactice";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: vi.fn(),
}));
const toast = vi.fn();
vi.mock("@/shared/Toast", () => ({ useToast: () => ({ toast }) }));

const { api, ApiError } = await import("@/lib/api");
const { useEntreeCode } = await import("./useAllouer");

const posts = () =>
  vi.mocked(api).mock.calls.filter(([, o]) => (o as { method?: string })?.method === "POST");
const recharger = vi.fn(async () => {});
const entree = (q: string) =>
  renderHook(() => useEntreeCode(5, [alloc(1, 9, { equipment_barcode: "BPM-000009" })], recharger))
    .result.current(q);

beforeEach(() => {
  vi.mocked(api).mockReset();
  toast.mockReset();
});

describe("Entrée dans la recherche", () => {
  it("code exact : alloue la fiche et son contenu", async () => {
    vi.mocked(api).mockResolvedValueOnce({ id: 10, nom: "MH" }).mockResolvedValueOnce({ id: 99 });
    expect(await entree("bpm-000010")).toBe(true);
    expect(posts()[0]).toMatchObject([
      "/prestations/5/allocations",
      { body: { equipment_id: 10, quantite: 1, inclure_contenu: true } },
    ]);
    expect(recharger).toHaveBeenCalled();
  });
  it("déjà dans la prestation : le dit, sans requête", async () => {
    expect(await entree("bpm-000009")).toBe(false);
    expect(api).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("déjà dans la prestation"), "info");
  });
  it("simple texte : rien n'est ajouté, aucune erreur", async () => {
    vi.mocked(api).mockRejectedValueOnce(new ApiError(404, "Introuvable"));
    expect(await entree("pied")).toBe(false);
    expect(posts()).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });
});
