import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { mergeEquipments, replaceEquipments } from "@/lib/equipmentMirror";
import type { Categorie, EquipmentListItem } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Icon } from "@/shared/Icon";
import { Puce, Puces } from "@/shared/Puce";
import { Squelette } from "@/shared/Squelette";
import { SearchInput } from "@/shared/SearchInput";
import { EquipmentRow } from "@/features/equipment/EquipmentRow";
import {
  ETATS,
  filtrerParc,
  lireCategorie,
  lireEtat,
  pucesCategories,
  type FiltreCategorie,
  type FiltreEtat,
} from "./filtreParc";

export function CatalogPage() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Staff";
  const [params, setParams] = useSearchParams();
  const [equipments, setEquipments] = useState<EquipmentListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [categories, setCategories] = useState<Categorie[]>([]);
  // Filtres dans l'URL : le retour depuis une fiche les retrouve.
  const categorie = lireCategorie(params.get("categorie"));
  const etat = lireEtat(params.get("etat"));
  const archived = etat === "archives";
  const [etatsOuverts, setEtatsOuverts] = useState(false);
  // Un filtre actif ne se cache jamais.
  const montrerEtats = etatsOuverts || etat !== null;

  useEffect(() => {
    // Sans les catégories (première ouverture hors ligne), la liste reste utilisable.
    void api<Categorie[]>("/categories")
      .then(setCategories)
      .catch(() => {});
  }, []);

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

  function poser(cle: "categorie" | "etat", valeur: string | null) {
    const next = new URLSearchParams(params);
    if (valeur === null) next.delete(cle);
    else next.set(cle, valeur);
    setParams(next, { replace: true });
  }
  const choisirCategorie = (c: FiltreCategorie) =>
    poser("categorie", c === "toutes" ? null : String(c));
  const choisirEtat = (e: FiltreEtat) => poser("etat", e === etat ? null : e);

  const filtered = useMemo(
    () => filtrerParc(equipments, categories, { categorie, etat, q: query }),
    [equipments, categories, categorie, etat, query],
  );
  const { lignee, choix } = useMemo(
    () => pucesCategories(categories, equipments, categorie),
    [categories, equipments, categorie],
  );
  const sansCategorie = equipments.some((e) => e.categorie_id === null);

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

      <div className="flex gap-2">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Nom, code-barres ou modèle…"
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          aria-label="Filtrer"
          title="Filtrer"
          aria-expanded={montrerEtats}
          onClick={() => {
            if (etat !== null) poser("etat", null);
            setEtatsOuverts(!montrerEtats);
          }}
          className={`flex h-11 w-11 flex-none items-center justify-center rounded-xl border transition-colors ${
            montrerEtats
              ? "border-accent-fg bg-accent-soft text-accent-fg"
              : "border-line-strong hover:bg-surface-muted"
          }`}
        >
          <Icon name="filter_list" className="text-2xl" />
        </button>
      </div>

      <div className="space-y-1">
        {montrerEtats && (
          <Puces label="État du matériel">
            {ETATS.map((e) => (
              <Puce key={e.value} active={etat === e.value} onClick={() => choisirEtat(e.value)}>
                {e.label}
              </Puce>
            ))}
          </Puces>
        )}
        <Puces label="Catégorie" toutVoir={lignee.length === 0}>
          {lignee.length === 0 && (
            <Puce active={categorie === "toutes"} onClick={() => choisirCategorie("toutes")}>
              Tous
            </Puce>
          )}
          {lignee.map((c) => (
            <Puce
              key={c.id}
              active
              retirable
              onClick={() => choisirCategorie(c.parent_id ?? "toutes")}
            >
              {c.nom}
            </Puce>
          ))}
          {choix.map((c) => (
            <Puce key={c.id} active={false} onClick={() => choisirCategorie(c.id)}>
              {c.nom}
            </Puce>
          ))}
          {lignee.length === 0 && sansCategorie && categories.length > 0 && (
            <Puce active={categorie === "aucune"} onClick={() => choisirCategorie("aucune")}>
              Sans catégorie
            </Puce>
          )}
        </Puces>
      </div>

      {loading && equipments.length === 0 && <Squelette vignette />}

      {error && !loading && (
        <p className="py-8 text-center text-sm text-danger-fg">{error}</p>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="inventory_2" className="text-4xl" />
          <p className="text-sm">Aucun équipement trouvé.</p>
        </div>
      )}

      {!error && filtered.length > 0 && (
        <ul className="rafraichit liste" aria-busy={loading}>
          {filtered.map((e) => (
            <EquipmentRow key={e.id} item={e} />
          ))}
        </ul>
      )}

    </div>
  );
}

