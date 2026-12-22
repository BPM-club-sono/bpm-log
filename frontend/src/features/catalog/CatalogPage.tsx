import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { mergeEquipments, replaceEquipments } from "@/lib/equipmentMirror";
import type { EquipmentListItem, EquipmentType } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Icon } from "@/shared/Icon";
import { Puce, Puces } from "@/shared/Puce";
import { SearchInput } from "@/shared/SearchInput";
import { EquipmentRow } from "@/features/equipment/EquipmentRow";
import { correspond } from "@/lib/recherche";

type Filtre = "tous" | EquipmentType | "externe";

const FILTRES: { value: Filtre; label: string }[] = [
  { value: "tous", label: "Tous" },
  { value: "standard", label: "Standard" },
  { value: "vrac", label: "Vrac" },
  { value: "consommable", label: "Consommables" },
  { value: "externe", label: "Externe" },
];

/** Les autres entrées du domaine « Parc », avec ce qu'on y trouve. */
const VUES: { to: string; icon: string; label: string; hint: string; staff?: boolean }[] = [
  { to: "/inventaire/rangement", icon: "shelves", label: "Rangement", hint: "Lieux et caisses" },
  { to: "/modeles", icon: "category", label: "Modèles", hint: "Unités par modèle" },
  { to: "/etiquettes", icon: "qr_code_2", label: "Étiquettes", hint: "QR à imprimer" },
  {
    to: "/referentiel",
    icon: "tune",
    label: "Fiches techniques",
    hint: "Champs, prises",
    staff: true,
  },
];

export function CatalogPage() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Staff";
  const [params, setParams] = useSearchParams();
  const [equipments, setEquipments] = useState<EquipmentListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initial = (params.get("type") as Filtre | null) ?? "tous";
  const [filtre, setFiltre] = useState<Filtre>(
    FILTRES.some((f) => f.value === initial) ? initial : "tous",
  );
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const eq = await api<EquipmentListItem[]>(
          archived ? "/equipments?archive=1" : "/equipments",
        );
        if (!active) return;
        setEquipments(eq);
        // Alimente le miroir hors ligne au passage : la liste est déjà là.
        // Vue « archives » = liste partielle, donc fusion et non remplacement.
        void (archived ? mergeEquipments(eq) : replaceEquipments(eq));
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? "Impossible de charger le parc matériel."
            : "Erreur réseau. Réessaie.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [archived]);

  // Lien « voir les unités d'un modèle » (`?modele=<id>`, après une
  // création en série) : pas de filtre caché, on pré-remplit la recherche avec
  // le nom du modèle, que l'utilisateur voit et efface comme n'importe quelle saisie.
  const modeleParam = params.get("modele");
  useEffect(() => {
    if (!modeleParam || loading) return;
    const nom = equipments.find((e) => String(e.modele_id) === modeleParam)?.modele_nom;
    if (nom) setQuery(nom);
    const next = new URLSearchParams(params);
    next.delete("modele");
    setParams(next, { replace: true });
  }, [modeleParam, loading, equipments, params, setParams]);

  function selectFiltre(f: Filtre) {
    setFiltre(f);
    if (f === "tous") setParams({});
    else setParams({ type: f });
  }

  const filtered = useMemo(() => {
    return equipments.filter((e) => {
      if (filtre === "externe" && !e.externe) return false;
      if (filtre !== "tous" && filtre !== "externe" && e.type !== filtre) return false;
      if (!correspond(query, e.nom, e.nom_court, e.barcode_uid, e.modele_nom)) return false;
      return true;
    });
  }, [equipments, query, filtre]);

  // Part du parc en état de marche : c'est ici qu'on la cherche d'abord.
  // Même calcul que `/dashboard` (le matériel réformé ne compte pas).
  const actifs = equipments.filter((e) => e.statut_actuel !== "Reforme");
  const sante =
    !archived && actifs.length > 0
      ? Math.round(
          (100 * actifs.filter((e) => e.statut_actuel === "Fonctionnel").length) /
            actifs.length,
        )
      : null;

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="titre-ecran">Parc matériel</h1>
          <p className="text-sm text-fg-muted">
            {filtered.length} équipement{filtered.length > 1 ? "s" : ""}
            {sante !== null && query === "" && filtre === "tous" && `, ${sante} % en état`}
          </p>
        </div>
        {canEdit && (
          <Link
            to="/inventaire/nouveau"
            aria-label="Ajouter un matériel"
            className="inline-flex h-11 flex-none items-center gap-1 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-on transition-colors hover:bg-accent-hover"
          >
            <Icon name="add" className="text-xl" />
            Ajouter
          </Link>
        )}
      </header>

      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Nom, code-barres ou modèle…"
      />

      {/* Les autres vues du parc. Elles s'effacent dès qu'on cherche. */}
      {query === "" && (
        <nav aria-label="Vues du parc" className="grid grid-cols-2 gap-2">
          {VUES.filter((v) => canEdit || !v.staff).map((v) => (
            <Link
              key={v.to}
              to={v.to}
              className="flex min-h-16 items-center gap-3 rounded-2xl last:odd:col-span-2 bg-surface px-3 py-2 shadow-card transition-colors hover:bg-surface-muted"
            >
              <Icon name={v.icon} className="text-2xl text-fg-muted" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{v.label}</span>
                <span className="block truncate text-xs text-fg-muted">{v.hint}</span>
              </span>
            </Link>
          ))}
        </nav>
      )}

      <Puces label="Type de matériel">
        {FILTRES.map((f) => (
          <Puce key={f.value} active={filtre === f.value} onClick={() => selectFiltre(f.value)}>
            {f.label}
          </Puce>
        ))}
        <Puce active={archived} onClick={() => setArchived((v) => !v)}>
          Archives
        </Puce>
      </Puces>

      {loading && <p className="py-8 text-center text-sm text-fg-muted">Chargement…</p>}

      {error && !loading && (
        <p className="py-8 text-center text-sm text-danger-fg">{error}</p>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="inventory_2" className="text-4xl" />
          <p className="text-sm">Aucun équipement trouvé.</p>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <ul className="liste">
          {filtered.map((e) => (
            <EquipmentRow key={e.id} item={e} />
          ))}
        </ul>
      )}

    </div>
  );
}

