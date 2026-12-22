import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Allocation, PrestationDetail } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Icon } from "@/shared/Icon";
import { EquipmentForm } from "@/features/equipment/EquipmentForm";
import { LocationsRendues } from "./LocationsRendues";
import { TotauxCard } from "./TotauxCard";
import { formatPrix } from "@/features/specs/format";
import { BarreAjout } from "./BarreAjout";
import { ArbrePresta } from "./ArbrePresta";
import { arbrePresta } from "./arbrePresta";
import { FiltresPresta } from "./FiltresPresta";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { useToast } from "@/shared/Toast";
import { estHs, STATUT_ALLOC_LABEL } from "./presta";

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
  const [showModal, setShowModal] = useState(false);
  const [nomCreation, setNomCreation] = useState("");
  const [reopening, setReopening] = useState(false);
  // "tous" | "interne" | String(fournisseur_id) — un loueur précis.
  const [filter, setFilter] = useState<string>("tous");
  const allocatedIds = useMemo(
    () => new Set(allocs.map((a) => a.equipment_id)),
    [allocs],
  );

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
        className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-fg-muted hover:text-danger-fg"
        aria-label="Retirer"
      >
        <Icon name="delete" className="text-lg" />
      </button>
    ) : null;

  return (
    <div className="space-y-4">
      <TotauxCard totaux={detail.totaux} />
      {detail.statut === "Terminee" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-surface p-3">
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
        <div className="flex items-center gap-2 rounded-xl border border-danger bg-danger-soft p-3 text-sm text-danger-fg">
          <Icon name="warning" className="text-lg" />
          {nbHs} unité{nbHs > 1 ? "s" : ""} HS dans la prestation : à remplacer.
        </div>
      )}
      {editable && (
        <div className="space-y-2">
          <BarreAjout
            prestaId={detail.id}
            value={search}
            onChange={setSearch}
            version={allocs.map((a) => a.id).join(",")}
            allocatedIds={allocatedIds}
            onChanged={onReload}
            onCreer={(nom) => {
              setNomCreation(nom);
              setShowModal(true);
            }}
          />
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
          // Ligne ajoutée hors ligne (id négatif) : pas encore de fiche à ouvrir.
          lienLigne={(a) => (a.equipment_id > 0 ? `/inventaire/${a.equipment_id}` : undefined)}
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
                className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-muted"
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
              nomDefault={nomCreation}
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

