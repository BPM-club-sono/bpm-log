import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Emplacement } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Button } from "@/shared/Button";
import { Champ, CHAMP } from "@/shared/Champ";
import { Icon } from "@/shared/Icon";
import { useToast } from "@/shared/Toast";
import { Entete } from "@/shared/Entete";
import { Feuille } from "@/shared/Feuille";
import { Squelette } from "@/shared/Squelette";

/** Chemin lisible « Dépôt › Étagère A » pour situer un emplacement imbriqué. */
function cheminDe(em: Emplacement, parIndex: Map<number, Emplacement>): string {
  const segments: string[] = [];
  const vus = new Set<number>();
  let courant = em.parent_id != null ? parIndex.get(em.parent_id) : undefined;
  while (courant && !vus.has(courant.id)) {
    vus.add(courant.id);
    segments.unshift(courant.nom);
    courant = courant.parent_id != null ? parIndex.get(courant.parent_id) : undefined;
  }
  return segments.join(" › ");
}

export function EmplacementsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canManage = user?.role === "Admin" || user?.role === "Staff";

  const [items, setItems] = useState<Emplacement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Emplacement | null>(null);
  const [ouverte, setOuverte] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api<Emplacement[]>("/emplacements"));
      setError(null);
    } catch {
      setError("Impossible de charger les lieux.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function ouvrir(em: typeof editing) {
    setEditing(em);
    setOuverte(true);
  }

  const parIndex = useMemo(() => new Map(items.map((e) => [e.id, e])), [items]);

  async function remove(em: Emplacement) {
    if (!window.confirm(`Supprimer le lieu « ${em.nom} » ?`)) return;
    try {
      await api(`/emplacements/${em.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((x) => x.id !== em.id));
      setOuverte(false);
      toast("Lieu supprimé.", "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast(err.message, "error");
      } else {
        toast("Suppression impossible.", "error");
      }
    }
  }

  return (
    <div className="space-y-5">
      <Entete
        retour={{ to: "/gestion", label: "Gérer" }}
        titre="Lieux de rangement"
        action={
          canManage && (
            <Button onClick={() => ouvrir(null)}>
              <Icon name="add" className="text-xl" />
              Nouveau
            </Button>
          )
        }
      />

      {loading && <Squelette />}
      {error && <p className="text-sm text-danger-fg">{error}</p>}

      {!loading && items.length === 0 && (
        <p className="text-sm text-fg-muted">Aucun lieu enregistré.</p>
      )}

      {items.length > 0 && (
      <ul className="liste">
        {items.map((em) => {
          const chemin = cheminDe(em, parIndex);
          return (
            <li key={em.id}>
              <button
                type="button"
                disabled={!canManage}
                onClick={() => ouvrir(em)}
                className="ligne min-h-16"
              >
                <Icon name="pin_drop" className="text-xl text-fg-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{em.nom}</span>
                  <span className="block truncate text-sm text-fg-muted">
                    {[chemin || "Racine", em.zone_stockage].filter(Boolean).join(", ")}
                  </span>
                </span>
                {canManage && <Icon name="chevron_right" className="text-xl text-fg-muted" />}
              </button>
            </li>
          );
        })}
      </ul>
      )}

      <Feuille
        ouverte={ouverte}
        titre={editing ? "Modifier le lieu" : "Nouveau lieu"}
        onFermer={() => setOuverte(false)}
      >
        <EmplacementForm
          key={editing?.id ?? "nouveau"}
          initial={editing}
          emplacements={items}
          onDelete={() => editing && void remove(editing)}
          onSaved={async () => {
            setOuverte(false);
            await load();
          }}
        />
      </Feuille>
    </div>
  );
}

function EmplacementForm({
  initial,
  emplacements,
  onDelete,
  onSaved,
}: {
  initial: Emplacement | null;
  emplacements: Emplacement[];
  onDelete: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [nom, setNom] = useState(initial?.nom ?? "");
  const [zone, setZone] = useState(initial?.zone_stockage ?? "");
  const [parentId, setParentId] = useState<number | null>(initial?.parent_id ?? null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Parents possibles : tout sauf soi-même et sa descendance (sinon cycle).
  const parentsPossibles = useMemo(() => {
    if (!initial) return emplacements;
    const interdits = new Set<number>([initial.id]);
    let taille = 0;
    while (interdits.size !== taille) {
      taille = interdits.size;
      for (const e of emplacements) {
        if (e.parent_id != null && interdits.has(e.parent_id)) interdits.add(e.id);
      }
    }
    return emplacements.filter((e) => !interdits.has(e.id));
  }, [emplacements, initial]);

  async function save() {
    if (!nom.trim()) {
      setErr("Le nom est requis.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const body = {
        nom: nom.trim(),
        zone_stockage: zone.trim() || null,
        parent_id: parentId,
      };
      if (initial) {
        await api(`/emplacements/${initial.id}`, { method: "PATCH", body });
      } else {
        await api("/emplacements", { method: "POST", body });
      }
      toast(initial ? "Lieu modifié." : "Lieu créé.", "success");
      await onSaved();
    } catch (error) {
      setErr(
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Enregistrement impossible.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <Champ label="Nom">
        <input
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          placeholder="Étagère A, Dépôt, Camion…"
          className={CHAMP}
        />
      </Champ>
      <Champ label="Zone de stockage" facultatif>
        <input
          value={zone}
          onChange={(e) => setZone(e.target.value)}
          placeholder="Local technique, Sous-sol…"
          className={CHAMP}
        />
      </Champ>
      <Champ label="Rangé dans" facultatif>
        <select
          value={parentId ?? ""}
          onChange={(e) => setParentId(e.target.value ? Number(e.target.value) : null)}
          className={CHAMP}
        >
          <option value="">Racine</option>
          {parentsPossibles.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nom}
            </option>
          ))}
        </select>
      </Champ>
      {err && <p className="text-sm text-danger-fg">{err}</p>}
      <Button className="w-full" loading={saving} onClick={() => void save()}>
        Enregistrer
      </Button>
      {initial && (
        <Button variant="ghost" className="w-full !text-danger-fg" onClick={onDelete}>
          <Icon name="delete" className="text-xl" />
          Supprimer le lieu
        </Button>
      )}
    </div>
  );
}
