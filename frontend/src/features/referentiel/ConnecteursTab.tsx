import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Connecteur } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Champ, CHAMP } from "@/shared/Champ";
import { Feuille } from "@/shared/Feuille";
import { Icon } from "@/shared/Icon";
import { SearchInput } from "@/shared/SearchInput";
import { useToast } from "@/shared/Toast";
import { useCanManage, useFail } from "./shared";
import { correspond } from "@/lib/recherche";
import { Squelette } from "@/shared/Squelette";

/** Catalogue des connecteurs : recherche, lignes pleine largeur, une feuille pour créer, renommer ou supprimer. */
export function ConnecteursTab() {
  const { toast } = useToast();
  const canManage = useCanManage();
  const fail = useFail();

  const [items, setItems] = useState<Connecteur[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [ouverte, setOuverte] = useState(false);
  const [edite, setEdite] = useState<Connecteur | null>(null);
  const [nom, setNom] = useState("");

  const load = useCallback(async () => {
    try {
      setItems(await api<Connecteur[]>("/connecteurs"));
      setError(null);
    } catch {
      setError("Impossible de charger les connecteurs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function ouvrir(c: Connecteur | null) {
    setEdite(c);
    setNom(c?.nom ?? "");
    setOuverte(true);
  }

  async function enregistrer() {
    if (!nom.trim()) return;
    try {
      await api(edite ? `/connecteurs/${edite.id}` : "/connecteurs", {
        method: edite ? "PATCH" : "POST",
        body: { nom: nom.trim() },
      });
      setOuverte(false);
      toast(edite ? "Connecteur renommé." : "Connecteur ajouté.", "success");
      await load();
    } catch (err) {
      fail(err, "Enregistrement impossible.");
    }
  }

  async function remove(c: Connecteur) {
    const usage =
      c.nb_utilisations > 0
        ? `\n\nIl est utilisé ${c.nb_utilisations} fois.`
        : "";
    if (!window.confirm(`Supprimer le connecteur « ${c.nom} » ?${usage}`)) return;
    try {
      await api(`/connecteurs/${c.id}`, { method: "DELETE" });
      setOuverte(false);
      toast("Connecteur supprimé.", "success");
      await load();
    } catch (err) {
      fail(err, "Suppression impossible.");
    }
  }

  const filtered = useMemo(() => {
    return items.filter((c) => correspond(query, c.nom));
  }, [items, query]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <SearchInput
          className="flex-1"
          value={query}
          onChange={setQuery}
          placeholder="Rechercher…"
          aria-label="Rechercher un connecteur"
        />
        {canManage && (
          <Button onClick={() => ouvrir(null)} aria-label="Nouveau connecteur">
            <Icon name="add" className="text-xl" />
            Nouveau
          </Button>
        )}
      </div>

      {loading && <Squelette />}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
      {!loading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="cable" className="text-4xl" />
          <p className="text-sm">Aucun connecteur trouvé.</p>
        </div>
      )}

      {filtered.length > 0 && (
        <ul className="liste">
          {filtered.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={!canManage}
                onClick={() => ouvrir(c)}
                className="ligne min-h-16"
              >
                <Icon name="cable" className="text-xl text-fg-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.nom}</span>
                  <span className="block text-sm text-fg-muted">
                    {c.nb_utilisations} utilisation{c.nb_utilisations > 1 ? "s" : ""}
                  </span>
                </span>
                {canManage && <Icon name="chevron_right" className="text-xl text-fg-muted" />}
              </button>
            </li>
          ))}
        </ul>
      )}

      <Feuille
        ouverte={ouverte}
        titre={edite ? "Modifier le connecteur" : "Nouveau connecteur"}
        onFermer={() => setOuverte(false)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void enregistrer();
          }}
        >
          <Champ label="Nom du connecteur">
            <input
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              placeholder="XLR 3, PowerCon…"
              className={CHAMP}
            />
          </Champ>
          <Button type="submit" className="w-full" disabled={!nom.trim()}>
            Enregistrer
          </Button>
          {edite && (
            <Button
              variant="ghost"
              className="w-full !text-danger-fg"
              onClick={() => void remove(edite)}
            >
              <Icon name="delete" className="text-xl" />
              Supprimer le connecteur
            </Button>
          )}
        </form>
      </Feuille>
    </div>
  );
}
