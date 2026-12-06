import { useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Allocation, EquipmentListItem, PrestationDetail } from "@/lib/types";
import { Button } from "@/shared/Button";
import { EquipmentSearch } from "@/shared/EquipmentSearch";
import { Icon } from "@/shared/Icon";
import { EquipmentForm } from "@/features/equipment/EquipmentForm";
import { LocationsRendues } from "./LocationsRendues";
import { TotauxCard } from "./TotauxCard";
import { formatPrix } from "@/features/specs/format";
import { ModeleSearch } from "./ModeleSearch";
import { ecrireModeRecherche, lireModeRecherche, type ModeRecherche } from "./modeRecherche";
import { ArbrePresta } from "./ArbrePresta";
import { arbrePresta } from "./arbrePresta";
import { FiltresPresta } from "./FiltresPresta";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { useToast } from "@/shared/Toast";
import { estHs, STATUT_ALLOC_LABEL, STATUT_BLOQUANT } from "./presta";

// --- Vue détail + gestion des allocations (en ligne) ---------------------

export function DetailView({
  detail,
  allocs,
  canManage,
  onReload,
}: {
  detail: PrestationDetail;
  allocs: Allocation[];
  canManage: boolean;
  onReload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [reopening, setReopening] = useState(false);
  // "tous" | "interne" | String(fournisseur_id) — un loueur précis.
  const [filter, setFilter] = useState<string>("tous");
  const [modeRecherche, setModeRecherche] = useState<ModeRecherche>(lireModeRecherche);
  const allocatedIds = useMemo(
    () => new Set(allocs.map((a) => a.equipment_id)),
    [allocs],
  );

  function basculerRecherche() {
    const next = modeRecherche === "modele" ? "nom" : "modele";
    ecrireModeRecherche(next);
    setModeRecherche(next);
    setSearch("");
  }

  async function addEquipment(eq: EquipmentListItem) {
    setAdding(true);
    try {
      const res = await api<Allocation>(`/prestations/${detail.id}/allocations`, {
        method: "POST",
        // Un contenant entraîne son contenu (les items suivent la caisse).
        body: { equipment_id: eq.id, quantite: 1, inclure_contenu: !!eq.est_contenant },
      });
      setSearch("");
      await onReload();
      const ignores = res.contenu_ignore ?? 0;
      if (ignores > 0) {
        toast(
          `${ignores} objet${ignores > 1 ? "s" : ""} du flight non ajouté${ignores > 1 ? "s" : ""} (HS ou déjà pris).`,
          "info",
        );
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Ajout impossible.", "error");
    } finally {
      setAdding(false);
    }
  }

  async function removeAllocation(alloc: Allocation) {
    if (
      alloc.statut !== "Planifie" &&
      !window.confirm(
        "Cette unité est déjà reçue ou sortie. La retirer de la prestation ? " +
          "Elle reste dans le parc ; son tarif sort de la presta.",
      )
    ) {
      return;
    }
    await api(`/prestations/${detail.id}/allocations/${alloc.id}`, {
      method: "DELETE",
    });
    await onReload();
  }

  async function rouvrir() {
    setReopening(true);
    try {
      await api(`/prestations/${detail.id}/reouverture`, { method: "POST" });
      await onReload();
      toast("Prestation rouverte.", "success");
    } catch {
      toast("Réouverture impossible.", "error");
    } finally {
      setReopening(false);
    }
  }

  // Le matériel reste ajustable jusqu'à la clôture — c'est la réouverture, et
  // non un statut intermédiaire, qui sert de garde-fou si on a oublié un item.
  const editable = canManage && detail.statut !== "Terminee";

  const options = optionsFiltre(allocs);
  const { visibles } = filtrerPresta(allocs, { filtre: filter, q: "" });
  const noeuds = arbrePresta(visibles);

  // Une unité (quantité 1) affiche son état ; un lot, ses compteurs.
  const metaLine = (a: Allocation) => (
    <p className="mt-1 text-xs text-fg-muted">
      {a.quantite === 1
        ? STATUT_ALLOC_LABEL[a.statut]
        : `Prévu ${a.quantite} · sorti ${a.quantite_sortie} · retourné ${a.quantite_retournee}`}
      {a.prix_unitaire != null && ` · ${formatPrix(a.prix_unitaire)}/u`}
    </p>
  );
  const nbHs = allocs.filter(estHs).length;
  const deleteBtn = (a: Allocation) =>
    editable && a.id > 0 ? (
      <button
        onClick={() => removeAllocation(a)}
        className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-fg-muted hover:text-danger"
        aria-label="Retirer"
      >
        <Icon name="delete" className="text-lg" />
      </button>
    ) : null;

  return (
    <div className="space-y-4">
      <TotauxCard totaux={detail.totaux} />
      {detail.statut === "Terminee" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-bg-soft p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Prestation clôturée</p>
            <p className="text-xs text-fg-muted">
              Le matériel n'est plus modifiable. Rouvre la prestation pour
              ajouter un oubli.
            </p>
          </div>
          {canManage && (
            <Button
              className="h-9 shrink-0 px-3 text-xs"
              onClick={rouvrir}
              loading={reopening}
            >
              Rouvrir
            </Button>
          )}
        </div>
      )}
      {detail.statut === "Terminee" && canManage && (
        <LocationsRendues prestaId={detail.id} onDone={onReload} />
      )}
      {nbHs > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          <Icon name="warning" className="text-lg" />
          {nbHs} unité{nbHs > 1 ? "s" : ""} HS dans la prestation : à remplacer.
        </div>
      )}
      {editable && (
        <div className="space-y-2">
          {modeRecherche === "modele" ? (
            <ModeleSearch
              prestaId={detail.id}
              value={search}
              onChange={setSearch}
              version={allocs.map((a) => a.id).join(",")}
              onChanged={onReload}
              onToggleMode={basculerRecherche}
            />
          ) : (
            <EquipmentSearch
              value={search}
              onChange={setSearch}
              onSelect={addEquipment}
              excludeIds={allocatedIds}
              disabled={adding}
              placeholder="Nom ou code-barres…"
              extraQuery={`pour_presta=${detail.id}`}
              indisponible={(e) =>
                STATUT_BLOQUANT[e.statut_actuel] ??
                (e.occupe_par ? `Pris · ${e.occupe_par.presta_nom}` : null)
              }
              renderMeta={(e) =>
                [e.modele_nom, e.est_contenant ? "contenu inclus" : null]
                  .filter(Boolean)
                  .join(" · ") || null
              }
              renderTrailing={() => (
                <Icon name="add_circle" className="text-xl text-fg-muted" />
              )}
              icon="search"
              onIconClick={basculerRecherche}
              iconLabel="Passer à la recherche par modèle"
            />
          )}

          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm font-medium text-fg-muted transition-colors hover:bg-bg-elev"
          >
            <Icon name="add" className="text-lg" />
            Ajouter du matériel (créer une fiche)
          </button>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-fg-muted">
            {allocs.length} ligne{allocs.length > 1 ? "s" : ""} allouée
            {allocs.length > 1 ? "s" : ""}
          </p>
        </div>

        <FiltresPresta options={options} valeur={filter} onChange={setFilter} />

        <ArbrePresta
          noeuds={noeuds}
          complementLigne={metaLine}
          droiteLigne={deleteBtn}
          actionsFlight={(f) => deleteBtn(f.alloc)}
        />
        {visibles.length === 0 && (
          <p className="py-8 text-center text-sm text-fg-muted">
            Aucun matériel alloué.
          </p>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-line bg-bg p-4 sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Ajouter du matériel</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-elev"
                aria-label="Fermer"
              >
                <Icon name="close" className="text-xl" />
              </button>
            </div>
            <p className="mb-3 text-xs text-fg-muted">
              Crée une fiche (tous types) et l'alloue automatiquement à la
              prestation.
            </p>
            <EquipmentForm
              externeDefault
              prestaId={detail.id}
              submitLabel="Créer et allouer"
              onCreated={async () => {
                setShowModal(false);
                setSearch("");
                await onReload();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

