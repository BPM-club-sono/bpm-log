import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Fournisseur } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Button } from "@/shared/Button";
import { Champ, CHAMP } from "@/shared/Champ";
import { Icon } from "@/shared/Icon";
import { useToast } from "@/shared/Toast";
import { LienBouton } from "@/shared/LienBouton";
import { Entete } from "@/shared/Entete";
import { Feuille } from "@/shared/Feuille";
import { Squelette } from "@/shared/Squelette";

export function FournisseursPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canManage = user?.role === "Admin" || user?.role === "Staff";

  const [items, setItems] = useState<Fournisseur[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Fournisseur | null>(null);
  const [ouverte, setOuverte] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api<Fournisseur[]>("/fournisseurs"));
      setError(null);
    } catch {
      setError("Impossible de charger les fournisseurs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function ouvrir(f: typeof editing) {
    setEditing(f);
    setOuverte(true);
  }

  async function toggleFavori(f: Fournisseur) {
    // Optimiste
    setItems((prev) =>
      prev.map((x) => (x.id === f.id ? { ...x, favori: !x.favori } : x)),
    );
    try {
      await api(`/fournisseurs/${f.id}`, {
        method: "PATCH",
        body: { favori: !f.favori },
      });
    } catch {
      await load();
      toast("Échec de la mise à jour.", "error");
    }
  }

  async function remove(f: Fournisseur) {
    if (!window.confirm(`Supprimer le fournisseur « ${f.nom} » ?`)) return;
    try {
      await api(`/fournisseurs/${f.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((x) => x.id !== f.id));
      setOuverte(false);
      toast("Fournisseur supprimé.", "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast("Rattaché à du matériel : suppression impossible.", "error");
      } else {
        toast("Suppression impossible.", "error");
      }
    }
  }

  return (
    <div className="space-y-5">
      <Entete
        retour={{ to: "/gestion", label: "Gérer" }}
        titre="Fournisseurs"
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
        <p className="text-sm text-fg-muted">Aucun fournisseur enregistré.</p>
      )}

      {items.length > 0 && (
      <ul className="liste">
        {items.map((f) => (
          <li key={f.id} className="flex items-stretch">
            <button
              type="button"
              disabled={!canManage}
              onClick={() => void toggleFavori(f)}
              className={`flex w-14 flex-none items-center justify-center pl-2 ${
                f.favori ? "text-warning-fg" : "text-fg-muted"
              }`}
              aria-label={f.favori ? "Retirer des favoris" : "Mettre en favori"}
            >
              <Icon name={f.favori ? "star" : "star_border"} className="text-xl" />
            </button>
            <button
              type="button"
              disabled={!canManage}
              onClick={() => ouvrir(f)}
              className="ligne min-h-16 flex-1 pl-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{f.nom}</span>
                <span className="block truncate text-sm text-fg-muted">
                  {[f.code, f.contact].filter(Boolean).join(", ") || "Sans contact"}
                </span>
              </span>
              {canManage && <Icon name="chevron_right" className="text-xl text-fg-muted" />}
            </button>
            {canManage && f.catalogue && (
              <LienBouton
                to={`/fournisseurs/${f.id}/catalogue`}
                icon="inventory_2"
                label={`Catalogue ${f.nom}`}
                className="mr-2 flex-none self-center"
              />
            )}
          </li>
        ))}
      </ul>
      )}

      <Feuille
        ouverte={ouverte}
        titre={editing ? "Modifier le fournisseur" : "Nouveau fournisseur"}
        onFermer={() => setOuverte(false)}
      >
        <FournisseurForm
          key={editing?.id ?? "nouveau"}
          initial={editing}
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

function FournisseurForm({
  initial,
  onDelete,
  onSaved,
}: {
  initial: Fournisseur | null;
  onDelete: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [nom, setNom] = useState(initial?.nom ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const [contact, setContact] = useState(initial?.contact ?? "");
  const [favori, setFavori] = useState(initial?.favori ?? false);
  const { user } = useAuth();
  const choisitCatalogue = !!initial && user?.role === "Admin";
  const [catalogue, setCatalogue] = useState(initial?.catalogue ?? "");
  const [lecteurs, setLecteurs] = useState<{ cle: string; nom: string }[]>([]);

  useEffect(() => {
    if (!choisitCatalogue) return;
    api<{ cle: string; nom: string }[]>("/catalogue/lecteurs").then(setLecteurs, () => {});
  }, [choisitCatalogue]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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
        code: code.trim() || null,
        contact: contact.trim() || null,
        favori,
      };
      if (initial) {
        // Envoyé seulement s'il change : le serveur le réserve aux Admins.
        const choix =
          catalogue !== (initial.catalogue ?? "") ? { catalogue: catalogue || null } : {};
        await api(`/fournisseurs/${initial.id}`, {
          method: "PATCH",
          body: { ...body, ...choix },
        });
      } else {
        await api("/fournisseurs", { method: "POST", body });
      }
      toast(initial ? "Fournisseur modifié." : "Fournisseur créé.", "success");
      await onSaved();
    } catch {
      setErr("Enregistrement impossible.");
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
          placeholder="Impact, Novelty, …"
          className={CHAMP}
        />
      </Champ>
      <Champ label="Trigramme" facultatif>
        <input
          value={code}
          onChange={(e) =>
            setCode(e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase().slice(0, 3))
          }
          placeholder="NOV"
          maxLength={3}
          className={`${CHAMP} font-mono uppercase`}
        />
        <span className="block text-sm text-fg-muted">
          Préfixe des références du matériel loué ici : {code || "EXT"}-000042.
        </span>
      </Champ>
      <Champ label="Contact">
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="Téléphone, e-mail, nom du commercial…"
          className={CHAMP}
        />
      </Champ>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={favori}
          onChange={(e) => setFavori(e.target.checked)}
          className="h-5 w-5 flex-none accent-accent"
        />
        Favori (accès rapide lors de l'ajout de matériel)
      </label>
      {choisitCatalogue && lecteurs.length > 0 && (
        <Champ label="Catalogue en ligne">
          <select value={catalogue} onChange={(e) => setCatalogue(e.target.value)} className={CHAMP}>
            <option value="">Aucun</option>
            {lecteurs.map((l) => (
              <option key={l.cle} value={l.cle}>
                Site {l.nom}
              </option>
            ))}
          </select>
        </Champ>
      )}
      {err && <p className="text-sm text-danger-fg">{err}</p>}
      <Button className="w-full" loading={saving} onClick={() => void save()}>
        Enregistrer
      </Button>
      {initial && (
        <Button variant="ghost" className="w-full !text-danger-fg" onClick={onDelete}>
          <Icon name="delete" className="text-xl" />
          Supprimer le fournisseur
        </Button>
      )}
    </div>
  );
}
