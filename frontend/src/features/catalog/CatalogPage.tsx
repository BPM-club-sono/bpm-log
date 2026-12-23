import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { mergeEquipments, replaceEquipments } from "@/lib/equipmentMirror";
import type { Categorie, EquipmentListItem } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { AutresFournisseurs } from "@/features/materiel/AutresFournisseurs";
import { BarreMateriel } from "@/features/materiel/BarreMateriel";
import { grouper } from "@/features/materiel/categories";
import { BPM, optionsFournisseur, TOUS } from "@/features/materiel/filtreFournisseur";
import { Groupes } from "@/features/materiel/Groupes";
import { ListeFiches } from "@/features/materiel/ListeFiches";
import { MenuMateriel } from "@/features/materiel/MenuMateriel";
import { useCategories } from "@/features/materiel/useCategories";
import { useFiltresMateriel } from "@/features/materiel/useFiltresMateriel";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { ETATS, filtrerParc } from "./filtreParc";

const AUCUNE: Categorie[] = [];

export function CatalogPage() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Staff";
  const [params, setParams] = useSearchParams();
  const [equipments, setEquipments] = useState<EquipmentListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cats = useCategories();
  const categories = cats ?? AUCUNE;
  const fournisseurs = useMemo(() => optionsFournisseur(equipments), [equipments]);
  // Le matériel de BPM d'abord : la moitié du parc peut être louée.
  const { filtres, actifs, poser, effacer } = useFiltresMateriel(
    ETATS,
    fournisseurs,
    categories,
    BPM,
  );
  const archived = filtres.etats.includes("archives");
  const [menuOuvert, setMenuOuvert] = useState(false);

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
    const unites = equipments.filter((e) => String(e.modele_id) === modeleParam);
    const nom = unites[0]?.modele_nom;
    if (nom) setQuery(nom);
    const next = new URLSearchParams(params);
    // Des unités louées : le filtre BPM les cacherait.
    if (unites.some((e) => e.externe)) next.set("fournisseur", TOUS);
    next.delete("modele");
    setParams(next, { replace: true });
  }, [modeleParam, loading, equipments, params, setParams]);

  const filtered = useMemo(
    () => filtrerParc(equipments, categories, filtres, query),
    [equipments, categories, filtres, query],
  );
  const groupes = useMemo(
    () => grouper(filtered, categories, (e) => e.categorie_id),
    [filtered, categories],
  );
  const ailleurs = useMemo(
    () =>
      query.trim() && filtres.fournisseur !== TOUS
        ? filtrerParc(equipments, categories, { ...filtres, fournisseur: TOUS }, query).length -
          filtered.length
        : 0,
    [query, equipments, categories, filtres, filtered],
  );

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="titre-ecran">Parc matériel</h1>
          <p className="text-sm text-fg-muted">
            {loading && equipments.length === 0
              ? "\u00a0"
              : `${filtered.length} équipement${filtered.length > 1 ? "s" : ""}`}
          </p>
        </div>
        <div className="flex flex-none gap-2">
          <Link
            to="/gestion"
            className="appui inline-flex h-11 items-center gap-2 rounded-xl border border-line-strong px-3 text-sm font-semibold hover:bg-surface-muted"
          >
            <Icon name="settings" className="text-xl" />
            Gérer
          </Link>
          {canEdit && (
            <Link
              to="/inventaire/nouveau"
              aria-label="Ajouter un matériel"
              className="appui inline-flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-on hover:bg-accent-hover"
            >
              <Icon name="add" className="text-2xl" />
            </Link>
          )}
        </div>
      </header>

      <BarreMateriel
        q={query}
        onQ={setQuery}
        label="Chercher dans le parc"
        actifs={actifs}
        onFiltrer={() => setMenuOuvert(true)}
      />
      <MenuMateriel
        ouvert={menuOuvert}
        titre="Filtrer le parc"
        mot="équipement"
        chargement={loading}
        cats={categories}
        filtres={filtres}
        etats={ETATS}
        fournisseurs={fournisseurs}
        tout={equipments}
        avec={(f) => filtrerParc(equipments, categories, f, query)}
        onPoser={poser}
        onEffacer={effacer}
        onFermer={() => setMenuOuvert(false)}
      />

      {((loading && equipments.length === 0) || !cats) && <Squelette />}

      {error && !loading && (
        <p className="py-8 text-center text-sm text-danger-fg">{error}</p>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="inventory_2" className="text-4xl" />
          <p className="text-sm">Aucun équipement trouvé.</p>
          <AutresFournisseurs nb={ailleurs} onVoir={() => poser({ fournisseur: TOUS })} />
          {actifs.length > 0 && ailleurs === 0 && (
            <button
              type="button"
              onClick={effacer}
              className="h-11 text-sm font-medium text-accent-fg"
            >
              Effacer les filtres
            </button>
          )}
        </div>
      )}

      {cats && !error && filtered.length > 0 && (
        <div className="rafraichit space-y-4" aria-busy={loading}>
          <Groupes groupes={groupes}>
            {(items) => <ListeFiches items={items} />}
          </Groupes>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <AutresFournisseurs nb={ailleurs} onVoir={() => poser({ fournisseur: TOUS })} />
      )}
    </div>
  );
}

