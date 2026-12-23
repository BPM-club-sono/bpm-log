import { useCallback, useEffect, useState } from "react";
import { syncEngine } from "@/lib/syncEngine";
import type { SyncQueueItem } from "@/lib/db";
import { normaliser } from "@/lib/barcode";
import { Button } from "@/shared/Button";
import { Entete } from "@/shared/Entete";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";

const TYPE_LABEL: Record<SyncQueueItem["type"], string> = {
  ticket_reparation: "Déclaration de panne",
  log_scan: "Scan",
  presta_check: "Pointage de prestation",
  quantite_delta: "Comptage",
  vrac_delta: "Comptage",
  conso_delta: "Comptage",
  deplacement: "Déplacement",
};

export function ConflictsPage() {
  const [items, setItems] = useState<SyncQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    const conflicts = await syncEngine.listConflicts();
    setItems(conflicts);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function retry(item: SyncQueueItem) {
    const newBarcode = edits[item.uuid_client]
      ? normaliser(edits[item.uuid_client])
      : undefined;
    const patch =
      newBarcode && newBarcode !== item.payload.barcode_uid
        ? { barcode_uid: newBarcode }
        : undefined;
    await syncEngine.retryItem(item.uuid_client, patch);
    await reload();
  }

  async function discard(uuid: string) {
    await syncEngine.discardItem(uuid);
    await reload();
  }

  if (loading) {
    return <Squelette fiche />;
  }

  const retour = { to: "/", label: "Accueil" };
  if (items.length === 0) {
    return (
      <div>
        <Entete retour={retour} titre="Actions refusées" />
        <div className="flex flex-col items-center gap-2 py-16 text-fg-muted">
          <Icon name="task_alt" className="text-5xl text-success-fg" />
          <p className="text-sm">Aucune action refusée.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Entete retour={retour} titre="Actions refusées">
        <p className="text-sm text-fg-muted">
          Saisies hors ligne que le serveur n'a pas acceptées : corrige et réessaie, ou abandonne.
        </p>
      </Entete>

      <ul className="space-y-3">
        {items.map((item) => (
          <li
            key={item.uuid_client}
            className="space-y-3 rounded-2xl bg-surface p-4 shadow-card"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">{TYPE_LABEL[item.type]}</p>
                <p className="text-xs text-fg-muted">
                  {new Date(item.offline_created_at).toLocaleString("fr-FR")}
                </p>
              </div>
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-fg">
                {item.retry_count} essai{item.retry_count > 1 ? "s" : ""}
              </span>
            </div>

            <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-fg">
              {item.last_error}
            </p>

            {typeof item.payload.barcode_uid === "string" && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-fg-muted">
                  Code-barres
                </label>
                <input
                  defaultValue={item.payload.barcode_uid}
                  onChange={(e) =>
                    setEdits((prev) => ({
                      ...prev,
                      [item.uuid_client]: e.target.value,
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base focus:border-accent-fg"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => retry(item)}>
                <Icon name="refresh" className="text-lg" />
                Réessayer
              </Button>
              <Button variant="danger" onClick={() => discard(item.uuid_client)}>
                <Icon name="delete" className="text-lg" />
                Abandonner
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
