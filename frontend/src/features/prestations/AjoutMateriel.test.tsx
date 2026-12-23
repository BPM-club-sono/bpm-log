import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EquipmentListItem, ModeleDispo } from "@/lib/types";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: vi.fn(),
}));
const toast = vi.fn();
vi.mock("@/shared/Toast", () => ({ useToast: () => ({ toast }) }));

const { api, ApiError } = await import("@/lib/api");
const { AjoutMateriel } = await import("./AjoutMateriel");

const PH = "Modèle, nom ou code…";

const modele: ModeleDispo = {
  modele_id: 1,
  nom: "MH-100",
  marque: null,
  fournisseur_id: null,
  fournisseur_nom: null,
  dispo: 2,
  total: 3,
  alloues: 0,
  retirables_libres: 0,
  retirables: 0,
};

function eq(id: number, nom: string, extra: Partial<EquipmentListItem> = {}): EquipmentListItem {
  return {
    id,
    barcode_uid: `BPM-${String(id).padStart(6, "0")}`,
    nom,
    categorie_id: null,
    categorie_nom: null,
    emplacement_id: null,
    emplacement_nom: null,
    statut_actuel: "Fonctionnel",
    photo_url: null,
    type: "standard",
    externe: false,
    vrac: null,
    conso: null,
    ...extra,
  };
}

const unite = eq(10, "MH-100 unité", { modele_id: 1 });
const flight = eq(11, "Flight MH", { est_contenant: true });
const sansModele = eq(12, "Pied MH");

const alloue = vi.fn(async () => {});

function Harness({ onCreer = () => {} }: { onCreer?: (n: string) => void }) {
  return <AjoutMateriel prestaId={5} allocs={[]} onReload={alloue} onCreer={onCreer} />;
}

function type(text: string) {
  fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: text } });
}

const posts = () =>
  vi.mocked(api).mock.calls.filter(([, o]) => (o as { method?: string } | undefined)?.method === "POST");

beforeEach(() => {
  vi.mocked(api).mockReset();
  toast.mockReset();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path.includes("/modeles?")) return [modele];
    if (path.startsWith("/equipments?")) return [unite, flight, sansModele];
    throw new Error(`inattendu ${path}`);
  });
});

describe("AjoutMateriel", () => {
  it("barre vide : aucun résultat, aucune requête", () => {
    render(<Harness />);
    expect(screen.queryByText("Modèles")).toBeNull();
    expect(screen.queryByText(/Créer «/)).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it("deux sections ; l'unité avec modèle est exclue des objets", async () => {
    render(<Harness />);
    type("MH");
    expect(await screen.findByText("Modèles")).toBeTruthy();
    expect(await screen.findByText("Flights et objets")).toBeTruthy();
    expect(screen.getByText("Flight MH")).toBeTruthy();
    expect(screen.getByText("Pied MH")).toBeTruthy();
    expect(screen.queryByText("MH-100 unité")).toBeNull();
    expect(screen.getByText(/contenu inclus/)).toBeTruthy();
  });

  it("ligne Créer présente avec texte, et transmet le nom", async () => {
    const onCreer = vi.fn();
    render(<Harness onCreer={onCreer} />);
    type("MH");
    fireEvent.click(await screen.findByText(/Créer « MH »/));
    expect(onCreer).toHaveBeenCalledWith("MH");
  });

  it("Entrée sur un code exact alloue la fiche", async () => {
    vi.mocked(api).mockImplementation(async (path: string, o?: unknown) => {
      if (path.startsWith("/equipments/by-barcode/")) return { id: 10, nom: "MH-100 unité" };
      if (path.includes("/allocations") && (o as { method?: string })?.method === "POST")
        return { id: 99 };
      if (path.startsWith("/equipments?")) return [unite];
      return [];
    });
    render(<Harness />);
    type("bpm-000010");
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/prestations/5/allocations");
    expect(posts()[0][1]).toMatchObject({ body: { equipment_id: 10, inclure_contenu: true } });
  });

  it("Entrée sur un texte sans code : aucun POST", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path.startsWith("/equipments/by-barcode/")) throw new ApiError(404, "Introuvable");
      return [];
    });
    render(<Harness />);
    type("pied");
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await waitFor(() =>
      expect(vi.mocked(api).mock.calls.some(([p]) => String(p).startsWith("/equipments/by-barcode/"))).toBe(true),
    );
    expect(posts()).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it("+ sur un flight l'ajoute, la ligne reste et compte 1", async () => {
    vi.mocked(api).mockImplementation(async (path: string, o?: unknown) => {
      if (path.startsWith("/equipments?")) return [flight];
      if ((o as { method?: string })?.method === "POST") return { id: 99 };
      return [];
    });
    render(<Harness />);
    type("Flight");
    const ligne = await screen.findByTestId("objet-Flight MH");
    expect(screen.getByRole("button", { name: "Retirer Flight MH" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ajouter Flight MH" }));
    expect(ligne).toHaveTextContent("1");
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][1]).toMatchObject({
      body: { equipment_id: 11, quantite: 1, inclure_contenu: true },
    });
    expect(screen.getByTestId("objet-Flight MH")).toBeInTheDocument();
  });
});
