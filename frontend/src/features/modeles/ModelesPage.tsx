import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { cheminDe, descendantsIds, enfants } from "@/lib/categories";
import type { Categorie, Modele } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Button } from "@/shared/Button";
import { Icon } from "@/shared/Icon";
import { Puce, Puces } from "@/shared/Puce";
import { SearchInput } from "@/shared/SearchInput";
import { ModeleForm } from "./ModeleForm";
import { ModeleRow } from "./ModeleRow";
import { correspond } from "@/lib/recherche";
import { Retour } from "@/shared/Retour";
import { Squelette } from "@/shared/Squelette";

/** Filtre de catégorie : id, « aucune » (modèles sans catégorie) ou tous. */
type Filtre = "tous" | "aucune" | number;

function lireFiltre(v: string | null): Filtre {
  if (v === "aucune") return "aucune";
  const n = Number(v);
  return v && Number.isInteger(n) ? n : "tous";
}

/** Modèles d'équipement (MH-100…) : recherche et filtre par catégorie, comme le
 *  Parc. Un modèle s'ouvre sur sa fiche (infos, spécifications, unités). */
export function ModelesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canManage = user?.role === "Admin" || user?.role === "Staff";
  const [params, setParams] = useSearchParams();

  const [items, setItems] = useState<Modele[]>([]);
  const [categories, setCategories] = useState<Categorie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const filtre = lireFiltre(params.get("categorie"));
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [mod, cat] = await Promise.all([
        api<Modele[]>("/modeles"),
        api<Categorie[]>("/categories"),
      ]);
      setItems(mod);
      setCategories(cat);
      setError(null);
    } catch {
      setError("Impossible de charger les modèles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (creating) formRef.current?.scrollIntoView({ block: "start" });
  }, [creating]);

  function selectFiltre(f: Filtre) {
    setParams(f === "tous" ? {} : { categorie: String(f) }, { replace: true });
  }

  const sansCategorie = items.some((m) => m.categorie_id == null);

  // Puces : les catégories racines, plus la catégorie filtrée si elle est plus
  // profonde (lien « Voir dans Modèles » d'une fiche catégorie).
  const puces = useMemo(() => {
    const racines = enfants(categories, null).map((c) => ({ value: c.id as Filtre, label: c.nom }));
    const choisie = categories.find((c) => c.id === filtre);
    if (choisie && choisie.parent_id !== null) {
      racines.push({ value: choisie.id, label: cheminDe(categories, choisie.id) });
    }
    return racines;
  }, [categories, filtre]);

  const filtered = useMemo(() => {
    // Une catégorie couvre aussi ses sous-catégories, à toute profondeur.
    const dans = typeof filtre === "number" ? descendantsIds(categories, filtre) : null;
    return items.filter((m) => {
      if (filtre === "aucune" && m.categorie_id != null) return false;
      if (dans && (m.categorie_id == null || !dans.has(m.categorie_id))) return false;
      if (!correspond(query, m.nom, m.nom_court, m.marque, m.categorie_chemin)) return false;
      return true;
    });
  }, [items, categories, query, filtre]);

  return (
    <div className="space-y-4">
      <Retour to="/gestion" label="Gérer" />

      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="titre-ecran">Modèles</h1>
          <p className="text-sm text-fg-muted">
            {loading ? "\u00a0" : `${filtered.length} modèle${filtered.length > 1 ? "s" : ""}`}
          </p>
        </div>
        {canManage && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Icon name="add" className="text-xl" />
            Nouveau modèle
          </Button>
        )}
      </header>

      {creating && canManage && (
        <div ref={formRef}>
          <ModeleForm
            initial={null}
            categories={categories}
            onCancel={() => setCreating(false)}
            onSaved={(m) => navigate(`/modeles/${m.id}`)}
          />
        </div>
      )}

      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Nom, marque ou catégorie…"
        aria-label="Rechercher un modèle"
      />

      <Puces label="Catégorie">
        {[
          { value: "tous" as Filtre, label: "Tous" },
          ...puces,
          ...(sansCategorie ? [{ value: "aucune" as Filtre, label: "Sans catégorie" }] : []),
        ].map((f) => (
          <Puce
            key={String(f.value)}
            active={filtre === f.value}
            onClick={() => selectFiltre(f.value)}
          >
            {f.label}
          </Puce>
        ))}
      </Puces>

      {loading && <Squelette />}
      {error && !loading && <p className="py-8 text-center text-sm text-danger-fg">{error}</p>}

      {!loading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="category" className="text-4xl" />
          <p className="text-sm">Aucun modèle trouvé.</p>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <ul className="liste">
          {filtered.map((m) => (
            <ModeleRow key={m.id} modele={m} />
          ))}
        </ul>
      )}

    </div>
  );
}
