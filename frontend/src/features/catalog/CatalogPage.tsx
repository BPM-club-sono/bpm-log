import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { mergeEquipments, replaceEquipments } from "@/lib/equipmentMirror";
import type { Categorie, EquipmentListItem } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Icon } from "@/shared/Icon";
import { BoutonFiltres, FiltresActifs, type FiltreActif } from "@/shared/Filtres";
import { Squelette } from "@/shared/Squelette";
import { SearchInput } from "@/shared/SearchInput";
import { EquipmentRow } from "@/features/equipment/EquipmentRow";
import { AutresFournisseurs } from "./AutresFournisseurs";
import { BPM, lireFournisseur, optionsFournisseur, TOUS } from "./filtreFournisseur";
import { ETATS, filtrerParc, lireCategorie, lireEtats, type Filtres } from "./filtreParc";
import { MenuFiltres } from "./MenuFiltres";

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
  const etatParam = params.get("etat");
  const etats = useMemo(() => lireEtats(etatParam), [etatParam]);
  // Le matériel de BPM d'abord : la moitié du parc peut être louée.
  const fournisseur = lireFournisseur(params.get("fournisseur"), BPM);
  const archived = etats.includes("archives");
  const [menuOuvert, setMenuOuvert] = useState(false);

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
    const unites = equipments.filter((e) => String(e.modele_id) === modeleParam);
    const nom = unites[0]?.modele_nom;
    if (nom) setQuery(nom);
    const next = new URLSearchParams(params);
    // Des unités louées : le filtre BPM les cacherait.
    if (unites.some((e) => e.externe)) next.set("fournisseur", TOUS);
    next.delete("modele");
    setParams(next, { replace: true });
  }, [modeleParam, loading, equipments, params, setParams]);

  function poser(filtres: Partial<Filtres>) {
    const next = new URLSearchParams(params);
    const ecrire = (cle: string, valeur: string) =>
      valeur ? next.set(cle, valeur) : next.delete(cle);
    if (filtres.categorie !== undefined)
      ecrire("categorie", filtres.categorie === "toutes" ? "" : String(filtres.categorie));
    if (filtres.etats) ecrire("etat", filtres.etats.join(","));
    if (filtres.fournisseur !== undefined)
      ecrire("fournisseur", filtres.fournisseur === BPM ? "" : filtres.fournisseur);
    setParams(next, { replace: true });
  }

  const effacer = () => poser({ categorie: "toutes", etats: [], fournisseur: TOUS });

  const filtres = useMemo(
    () => ({ categorie, etats, fournisseur, q: query }),
    [categorie, etats, fournisseur, query],
  );
  const filtered = useMemo(
    () => filtrerParc(equipments, categories, filtres),
    [equipments, categories, filtres],
  );
  const ailleurs = useMemo(
    () =>
      query.trim() && fournisseur !== TOUS
        ? filtrerParc(equipments, categories, { ...filtres, fournisseur: TOUS }).length -
          filtered.length
        : 0,
    [query, fournisseur, equipments, categories, filtres, filtered],
  );
  const actifs: FiltreActif[] = [
    ...(categorie === "toutes"
      ? []
      : [
          {
            cle: "categorie",
            label:
              categorie === "aucune"
                ? "Sans catégorie"
                : (categories.find((c) => c.id === categorie)?.nom ?? "Catégorie"),
            retirer: () => poser({ categorie: "toutes" }),
          },
        ]),
    ...ETATS.filter((e) => etats.includes(e.value)).map((e) => ({
      cle: e.value,
      label: e.label,
      retirer: () => poser({ etats: etats.filter((x) => x !== e.value) }),
    })),
    ...(fournisseur === TOUS
      ? []
      : [
          {
            cle: "fournisseur",
            label:
              optionsFournisseur(equipments).find((o) => o.value === fournisseur)?.label ??
              "Fournisseur",
            retirer: () => poser({ fournisseur: TOUS }),
          },
        ]),
  ];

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
        <BoutonFiltres nb={actifs.length} onClick={() => setMenuOuvert(true)} />
      </div>

      <FiltresActifs actifs={actifs} />

      <MenuFiltres
        ouvert={menuOuvert}
        onFermer={() => setMenuOuvert(false)}
        equipments={equipments}
        categories={categories}
        filtres={filtres}
        chargement={loading}
        nb={filtered.length}
        actif={actifs.length > 0}
        onPoser={poser}
        onEffacer={effacer}
      />

      {loading && equipments.length === 0 && <Squelette vignette />}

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

      {!error && filtered.length > 0 && (
        <ul className="rafraichit liste" aria-busy={loading}>
          {filtered.map((e) => (
            <EquipmentRow key={e.id} item={e} />
          ))}
        </ul>
      )}

      {!loading && !error && filtered.length > 0 && (
        <AutresFournisseurs nb={ailleurs} onVoir={() => poser({ fournisseur: TOUS })} />
      )}
    </div>
  );
}

