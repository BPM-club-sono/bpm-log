import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "./db";

vi.mock("./api", () => ({
  api: vi.fn(),
  ApiError: class ApiError extends Error {
    status = 500;
  },
}));
const { api } = await import("./api");
const { syncEngine } = await import("./syncEngine");

/** Réponse /sync/batch qui applique tout ce qu'elle reçoit. */
function toutAppliquer(init: unknown) {
  const body = (init as { body: { items: { uuid_client: string }[] } }).body;
  return Promise.resolve({ applied: body.items.map((i) => i.uuid_client), conflicts: [] });
}

describe("syncEngine", () => {
  beforeEach(async () => {
    await db.sync_queue.clear();
    vi.mocked(api).mockReset();
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  });

  it("un évènement ajouté pendant un envoi part juste après, sans attendre le poll", async () => {
    // 1er envoi bloqué tant qu'on ne le libère pas.
    let liberer!: () => void;
    const bloque = new Promise<void>((r) => (liberer = r));
    vi.mocked(api)
      .mockImplementationOnce(async (_path, init) => {
        await bloque;
        return toutAppliquer(init);
      })
      .mockImplementation((_path, init) => toutAppliquer(init));

    await syncEngine.enqueue("presta_check", { n: 1 });
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    // Pendant l'envoi du 1er : le 2e est ajouté (son flush immédiat ne peut pas partir).
    await syncEngine.enqueue("presta_check", { n: 2 });
    liberer();

    // Le 2e part dans un second envoi, et la file se vide.
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect(await db.sync_queue.count()).toBe(0));
  });
});
