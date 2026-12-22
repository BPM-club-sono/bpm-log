import { useEffect, useState } from "react";
import { nomAffiche } from "@/lib/nomAffiche";
import { api, ApiError } from "@/lib/api";
import { normaliser } from "@/lib/barcode";
import type { Allocation, EquipmentListItem, ModeleDispo } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { SearchInput } from "@/shared/SearchInput";
import { useToast } from "@/shared/Toast";
import { LigneModele } from "./LigneModele";
import { cleModele } from "./modeleLabels";
import { STATUT_BLOQUANT } from "./presta";

const DEBOUNCE_MS = 300;
const MAX_OBJETS = 8;

function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

const CONFIRM_RETRAIT =
  "Les unités restantes sont déjà reçues ou rangées dans un flight. En retirer une de la " +
  "prestation ?\n\nElle reste dans le parc (et dans son flight) ; son tarif sort de la presta.";

/** Ce que la section « Modèles » ne couvre pas : les flights et les fiches sans modèle
 *  (le serveur choisit lui-même l'unité d'un modèle). */
const horsModele = (e: EquipmentListItem) => !!e.est_contenant || !e.modele_id;

interface BarreAjoutProps {
  prestaId: number;
  value: string;
  onChange: (value: string) => void;
  /** Change quand les allocations bougent ailleurs : les compteurs sont relus. */
  version: string;
  /** Équipements déjà alloués (non reproposés). */
  allocatedIds: ReadonlySet<number>;
  /** Appelé après chaque ajout / retrait (recharger les allocations). */
  onChanged: () => Promise<void>;
  /** « Créer « texte » comme nouvelle fiche… » : ouvre la modale de création. */
  onCreer: (nom: string) => void;
}

/** Barre d'ajout unique : une frappe interroge les modèles et le parc.
 *  Entrée sur un code-barres exact alloue directement la fiche.
 *  En ligne seulement (les compteurs sont l'état du serveur à l'instant T). */
export function BarreAjout({
  prestaId,
  value,
  onChange,
  version,
  allocatedIds,
  onChanged,
  onCreer,
}: BarreAjoutProps) {
  const { toast } = useToast();
  const online = useOnline();
  const [modeles, setModeles] = useState<ModeleDispo[]>([]);
  const [objets, setObjets] = useState<EquipmentListItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const q = value.trim();

  useEffect(() => {
    if (!online || !q) {
      setModeles([]);
      setObjets([]);
      return;
    }
    // Une réponse lente ne doit pas écraser celle d'une frappe plus récente.
    let stale = false;
    const timer = setTimeout(async () => {
      const enc = encodeURIComponent(q);
      const [m, o] = await Promise.allSettled([
        api<ModeleDispo[]>(`/prestations/${prestaId}/modeles?q=${enc}`),
        api<EquipmentListItem[]>(`/equipments?q=${enc}&pour_presta=${prestaId}`),
      ]);
      if (stale) return;
      setModeles(m.status === "fulfilled" ? m.value : []);
      setObjets(o.status === "fulfilled" ? o.value : []);
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [prestaId, q, online, version]);

  const objetsVisibles = objets
    .filter((e) => horsModele(e) && !allocatedIds.has(e.id))
    .slice(0, MAX_OBJETS);

  async function step(row: ModeleDispo, sens: "ajout" | "retrait") {
    // Plus d'unité libre : le retrait touche du matériel déjà reçu ou en flight.
    const force = sens === "retrait" && row.retirables_libres === 0;
    if (force && !window.confirm(CONFIRM_RETRAIT)) return;
    setBusy(cleModele(row));
    try {
      const updated = await api<ModeleDispo>(
        `/prestations/${prestaId}/modeles/${row.modele_id}/${sens}`,
        {
          method: "POST",
          body: { fournisseur_id: row.fournisseur_id, ...(force ? { force: true } : {}) },
        },
      );
      setModeles((prev) => prev.map((r) => (cleModele(r) === cleModele(row) ? updated : r)));
      await onChanged();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
    } finally {
      setBusy(null);
    }
  }

  /** Alloue la fiche ; un flight entraîne son contenu. Renvoie vrai si ajoutée. */
  async function allouer(id: number, estContenant: boolean): Promise<boolean> {
    setBusy(`eq:${id}`);
    try {
      const res = await api<Allocation>(`/prestations/${prestaId}/allocations`, {
        method: "POST",
        body: { equipment_id: id, quantite: 1, inclure_contenu: estContenant },
      });
      onChange("");
      await onChanged();
      const ignores = res.contenu_ignore ?? 0;
      if (ignores > 0) {
        toast(
          `${ignores} objet${ignores > 1 ? "s" : ""} du flight non ajouté${ignores > 1 ? "s" : ""} (HS ou déjà pris).`,
          "info",
        );
      }
      return true;
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Ajout impossible.", "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function entreeCode() {
    if (!q || busy) return;
    const code = normaliser(q);
    let fiche: { id: number; nom: string };
    try {
      fiche = await api<{ id: number; nom: string }>(
        `/equipments/by-barcode/${encodeURIComponent(code)}`,
      );
    } catch (e) {
      // 404 : ce n'est pas un code, les résultats restent affichés.
      if (!(e instanceof ApiError && e.status === 404)) {
        toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
      }
      return;
    }
    if (allocatedIds.has(fiche.id)) {
      toast(`« ${fiche.nom} » est déjà dans la prestation.`, "info");
      return;
    }
    // Contenu toujours demandé : sans effet pour une fiche qui n'est pas un flight.
    if (await allouer(fiche.id, true)) toast(`« ${fiche.nom} » ajouté.`, "success");
  }

  const aucun = online && q && modeles.length === 0 && objetsVisibles.length === 0;

  return (
    <div className="space-y-1.5">
      <SearchInput
        value={value}
        onChange={onChange}
        placeholder="Ajouter : modèle, nom ou code…"
        disabled={!online}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void entreeCode();
          }
        }}
      />
      {!online && <p className="text-xs text-fg-muted">Ajout de matériel disponible en ligne.</p>}

      {modeles.length > 0 && (
        <section>
          <h3 className="px-1 pb-1 text-xs font-medium text-fg-muted">Modèles</h3>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {modeles.map((r) => (
              <LigneModele
                key={cleModele(r)}
                row={r}
                pending={busy === cleModele(r)}
                onStep={(sens) => void step(r, sens)}
              />
            ))}
          </ul>
        </section>
      )}

      {objetsVisibles.length > 0 && (
        <section>
          <h3 className="px-1 pb-1 text-xs font-medium text-fg-muted">Flights et objets</h3>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {objetsVisibles.map((e) => {
              const raison =
                STATUT_BLOQUANT[e.statut_actuel] ??
                (e.occupe_par ? `Pris · ${e.occupe_par.presta_nom}` : null);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    disabled={busy !== null || raison !== null}
                    onClick={() => void allouer(e.id, !!e.est_contenant)}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted disabled:opacity-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                        {e.est_contenant && (
                          <Icon name="inventory_2" className="text-sm text-fg-muted" />
                        )}
                        {nomAffiche(e)}
                      </p>
                      <p className="font-mono text-xs text-fg-muted">
                        {e.barcode_uid}
                        {e.est_contenant ? " · contenu inclus" : ""}
                      </p>
                    </div>
                    {raison !== null ? (
                      <span className="flex-none rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger-fg">
                        {raison}
                      </span>
                    ) : (
                      <Icon name="add_circle" className="text-xl text-fg-muted" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {aucun && <p className="text-xs text-fg-muted">Aucun résultat pour « {q} ».</p>}

      {online && q && (
        <button
          type="button"
          onClick={() => onCreer(q)}
          className="flex h-11 w-full items-center gap-2 rounded-xl border border-dashed border-line px-3 text-left text-sm font-medium text-fg-muted transition-colors hover:bg-surface-muted"
        >
          <Icon name="add" className="text-lg" />
          <span className="truncate">Créer « {q} » comme nouvelle fiche…</span>
        </button>
      )}
    </div>
  );
}
