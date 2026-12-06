import { useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Allocation, EquipmentListItem, PrestationDetail } from "@/lib/types";
import { Button } from "@/shared/Button";
import { EquipmentSearch } from "@/shared/EquipmentSearch";
import { Icon } from "@/shared/Icon";
import { Repliable } from "@/shared/Repliable";
import { EquipmentForm } from "@/features/equipment/EquipmentForm";
import { LocationsRendues } from "./LocationsRendues";
import { TotauxCard } from "./TotauxCard";
import { formatPrix } from "@/features/specs/format";
import { ModeleSearch } from "./ModeleSearch";
import { ecrireModeRecherche, lireModeRecherche, type ModeRecherche } from "./modeRecherche";
import { buildAllocTree, fournisseurChips, grouperParModele } from "./prestationTree";
import { useToast } from "@/shared/Toast";
import { STATUT_ALLOC_LABEL, STATUT_BLOQUANT } from "./presta";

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

  const hasInterne = allocs.some((a) => !a.equipment_externe);
  const chips = fournisseurChips(allocs);
  const filterGroups: [string, string][] = [["tous", "Tous"]];
  if (hasInterne) filterGroups.push(["interne", "Matériel BPM"]);
  for (const c of chips) filterGroups.push([String(c.id), c.nom]);
  const visibleAllocs = allocs.filter((a) => {
    if (filter === "tous") return true;
    if (filter === "interne") return !a.equipment_externe;
    return a.equipment_externe && String(a.fournisseur_id) === filter;
  });

  // Arbre des contenants : les items d'un flight sont affichés imbriqués sous
  // leur caisse (style timeline), pas en vrac dans la liste plate.
  const { topLevel, descendantsOf } = buildAllocTree(visibleAllocs);
  // Unités d'un même modèle regroupées (dès 2) : chacune n'apparaît qu'une fois,
  // sous son modèle, même rangée dans un flight — étiquetée alors avec son flight,
  // et le flight renvoie au groupe plutôt que de la lister une seconde fois.
  const groupes = grouperParModele(visibleAllocs);
  const groupees = new Set(groupes.flatMap((g) => g.unites.map((u) => u.id)));
  const nomAlloc = (a: Allocation) =>
    a.equipment_nom ?? a.equipment_barcode ?? `#${a.equipment_id}`;
  const nomParEquipement = new Map(visibleAllocs.map((a) => [a.equipment_id, nomAlloc(a)]));
  const flightDe = (a: Allocation) =>
    a.equipment_contenant_id != null ? nomParEquipement.get(a.equipment_contenant_id) : undefined;

  const nbFlights = (unites: Allocation[]) =>
    new Set(unites.map((u) => u.equipment_contenant_id).filter((x) => x != null)).size;

  // Une unité (quantité 1) affiche son état ; un lot, ses compteurs.
  const metaLine = (a: Allocation) => (
    <p className="mt-1 text-xs text-fg-muted">
      {a.quantite === 1
        ? STATUT_ALLOC_LABEL[a.statut]
        : `Prévu ${a.quantite} · sorti ${a.quantite_sortie} · retourné ${a.quantite_retournee}`}
      {a.prix_unitaire != null && ` · ${formatPrix(a.prix_unitaire)}/u`}
    </p>
  );
  // Unité tombée en panne (ou perdue) depuis son allocation : à remplacer à la main.
  const estHs = (a: Allocation) =>
    a.statut !== "Retourne" && !!a.equipment_statut && !!STATUT_BLOQUANT[a.equipment_statut];
  const nbHs = allocs.filter(estHs).length;
  const badges = (a: Allocation) => (
    <>
      {estHs(a) && (
        <span className="flex-none rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-danger">
          {STATUT_BLOQUANT[a.equipment_statut!]}
        </span>
      )}
      {a.equipment_externe && (
        <span className="flex-none rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
          Location
        </span>
      )}
    </>
  );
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

  // Ligne d'une timeline (contenu de flight ou unités d'un modèle).
  const ligneTimeline = (c: Allocation, isLast: boolean, flight?: string) => (
    <li key={c.id} className="relative flex gap-3 pb-3 last:pb-0">
      {!isLast && <span className="absolute left-[7px] top-4 h-full w-px bg-line" />}
      <span className="relative z-10 mt-1 flex h-4 w-4 flex-none items-center justify-center">
        <span className="h-2.5 w-2.5 rounded-full border-2 border-line bg-bg" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          {descendantsOf(c).length > 0 && (
            <Icon name="inventory_2" className="flex-none text-sm text-fg-muted" />
          )}
          <span className="truncate">{nomAlloc(c)}</span>
          {flight && (
            <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-bg-elev px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">
              <Icon name="inventory_2" className="text-[11px]" />
              {flight}
            </span>
          )}
          {badges(c)}
        </p>
        {metaLine(c)}
      </div>
      {deleteBtn(c)}
    </li>
  );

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

        {filterGroups.length > 2 && (
          <div className="flex flex-wrap gap-1.5">
            {filterGroups.map(([f, label]) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  filter === f
                    ? "border-fg bg-fg text-bg"
                    : "border-line bg-bg-soft text-fg-muted"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <ul className="divide-y divide-line">
          {groupes.map((g) => (
            <li key={`modele-${g.modeleId}`} data-testid={`groupe-${g.nom}`}>
              <Repliable
                enteteClassName="py-3"
                entete={
                  <span className="block">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <Icon name="category" className="flex-none text-base text-fg-muted" />
                      <span className="truncate">{g.nom}</span>
                      {g.marque && (
                        <span className="truncate font-normal text-fg-muted">· {g.marque}</span>
                      )}
                    </span>
                    <span className="block pl-[26px] text-xs text-fg-muted">
                      {g.unites.length} unités
                      {nbFlights(g.unites) > 0 &&
                        ` · dans ${nbFlights(g.unites)} flight${nbFlights(g.unites) > 1 ? "s" : ""}`}
                    </span>
                  </span>
                }
              >
                <ol className="relative ml-2 mt-1 pb-3">
                  {g.unites.map((u, i) =>
                    ligneTimeline(u, i === g.unites.length - 1, flightDe(u)),
                  )}
                </ol>
              </Repliable>
            </li>
          ))}
          {topLevel
            .filter((a) => !groupees.has(a.id))
            .map((a) => {
              const contenu = descendantsOf(a);

              // Article simple (hors flight) : ligne plate classique.
              if (contenu.length === 0) {
                return (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 py-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{nomAlloc(a)}</p>
                      {metaLine(a)}
                    </div>
                    {badges(a)}
                    {deleteBtn(a)}
                  </li>
                );
              }

              // Flight : en-tête caisse + ses items en timeline (clairement dedans).
              // Les unités déjà listées sous leur modèle sont résumées en fin de liste.
              const children = contenu.filter((c) => !groupees.has(c.id));
              const renvois = new Map<string, number>();
              for (const c of contenu) {
                if (!groupees.has(c.id)) continue;
                const nom = c.equipment_modele_nom ?? "unités";
                renvois.set(nom, (renvois.get(nom) ?? 0) + 1);
              }
              return (
                <li key={`flight-${a.id}`}>
                  <Repliable
                    enteteClassName="py-3"
                    entete={
                      <span className="block">
                        <span className="flex items-center gap-1.5 text-sm font-semibold">
                          <Icon name="inventory_2" className="flex-none text-base text-fg-muted" />
                          <span className="truncate">{nomAlloc(a)}</span>
                          {badges(a)}
                        </span>
                        <span className="block pl-[26px] text-xs text-fg-muted">
                          {contenu.length} article{contenu.length > 1 ? "s" : ""}
                        </span>
                      </span>
                    }
                    actions={deleteBtn(a)}
                  >
                    <div className="pb-3">
                      {children.length > 0 && (
                        <ol className="relative ml-2 mt-1">
                          {children.map((c, i) => ligneTimeline(c, i === children.length - 1))}
                        </ol>
                      )}
                      {[...renvois].map(([nom, n]) => (
                        <p key={nom} className="mt-1 pl-[26px] text-xs italic text-fg-muted">
                          + {n} {nom}, voir plus haut
                        </p>
                      ))}
                    </div>
                  </Repliable>
                </li>
              );
            })}
        </ul>
        {visibleAllocs.length === 0 && (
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

