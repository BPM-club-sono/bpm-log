import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { syncEngine } from "@/lib/syncEngine";
import type { Allocation, PrestationDetail } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { normaliser } from "@/lib/barcode";
import { findByBarcode, mirrorCount, refreshEquipmentMirror } from "@/lib/equipmentMirror";
import { messageInconnu, verifierCodeSortie } from "./codeSortie";
import { Icon } from "@/shared/Icon";
import { ChecklistView, type ChecklistSens } from "./ChecklistView";
import { buildAllocTree } from "./prestationTree";
import { formatPeriode } from "@/lib/prestationDate";
import { useToast } from "@/shared/Toast";
import { STATUT_LABEL, STATUT_STYLE, derivePrestaStatut } from "./statut";
import { rapportCloture } from "./rapportCloture";

import { DetailView } from "./DetailView";
import { ClotureView } from "./ClotureView";
import { clamp } from "./presta";

type Mode = "info" | "sortie" | "retour" | "cloture";

export function PrestationDetailPage() {
  const { id } = useParams();
  const prestaId = Number(id);
  const { user } = useAuth();
  const canManage = user?.role === "Admin" || user?.role === "Staff";

  const [detail, setDetail] = useState<PrestationDetail | null>(null);
  const [allocs, setAllocs] = useState<Allocation[]>([]);
  const [mode, setMode] = useState<Mode>("info");
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  // --- Chargement : API en ligne, sinon snapshot Dexie -------------------
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await api<PrestationDetail>(`/prestations/${prestaId}`);
      setDetail(d);
      setAllocs(d.allocations);
      setOffline(false);
      // Préchargement auto : tout accès en ligne rafraîchit le snapshot offline.
      void db.presta_snapshots
        .get(prestaId)
        .then((existing) =>
          db.presta_snapshots.put({
            presta_id: prestaId,
            presta: d,
            allocations: d.allocations,
            // Conserve la 1re date de préparation ; sinon stamp à l'ouverture.
            prepared_at: existing?.prepared_at ?? new Date().toISOString(),
          }),
        )
        .catch(() => {
          // IndexedDB indisponible/quota : ne pas bloquer l'affichage en ligne.
        });
    } catch (err) {
      // Hors-ligne : on retombe sur le snapshot préchargé.
      const snap = await db.presta_snapshots.get(prestaId);
      if (snap) {
        setDetail(snap.presta);
        setAllocs(snap.allocations);
        setOffline(true);
      } else {
        setError(
          err instanceof ApiError
            ? "Prestation introuvable."
            : "Hors-ligne et non préparée pour le terrain.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [prestaId]);

  useEffect(() => {
    void load();
  }, [load]);

  // --- Persistance du snapshot local (pour l'offline) --------------------
  const persistSnapshot = useCallback(
    async (nextAllocs: Allocation[]) => {
      if (!detail) return;
      const existing = await db.presta_snapshots.get(prestaId);
      await db.presta_snapshots.put({
        presta_id: prestaId,
        presta: { ...detail, allocations: nextAllocs },
        allocations: nextAllocs,
        prepared_at: existing?.prepared_at ?? new Date().toISOString(),
      });
    },
    [detail, prestaId],
  );

  // Le statut suit le pointage (miroir de services/prestation_statut.py côté
  // serveur). On le dérive aussi localement pour que le badge bouge hors-ligne,
  // là où le serveur ne tranchera qu'à la synchro.
  useEffect(() => {
    setDetail((prev) => {
      if (!prev) return prev;
      const statut = derivePrestaStatut(allocs, prev.statut);
      return statut === prev.statut ? prev : { ...prev, statut };
    });
  }, [allocs]);

  const anomalies = useMemo(() => rapportCloture(allocs).anomalies, [allocs]);

  // --- Checklist : application d'un delta unitaire -----------------------
  const applyDelta = useCallback(
    (alloc: Allocation, sens: ChecklistSens, delta: number) => {
      setAllocs((prev) => {
        const next = prev.map((a) => {
          if (a.id !== alloc.id) return a;
          if (sens === "sortie") {
            const v = clamp(a.quantite_sortie + delta, 0, a.quantite);
            if (v === a.quantite_sortie) return a;
            return { ...a, quantite_sortie: v };
          }
          const v = clamp(a.quantite_retournee + delta, 0, a.quantite_sortie);
          if (v === a.quantite_retournee) return a;
          // Miroir du serveur : un perdu / en suspens entièrement rendu sort du rapport.
          const regle =
            v >= a.quantite_sortie &&
            (a.decision_cloture === "perdu" || a.decision_cloture === "ouvert");
          return {
            ...a,
            quantite_retournee: v,
            ...(regle ? { decision_cloture: null } : {}),
          };
        });
        void persistSnapshot(next);
        return next;
      });

      // Effective delta peut être 0 si déjà au bord : on n'empile alors rien.
      const cur = sens === "sortie" ? alloc.quantite_sortie : alloc.quantite_retournee;
      const max = sens === "sortie" ? alloc.quantite : alloc.quantite_sortie;
      const applied = clamp(cur + delta, 0, max) - cur;
      if (applied === 0) return;

      const target =
        alloc.equipment_id > 0
          ? { equipment_id: alloc.equipment_id }
          : { barcode_uid: alloc.equipment_barcode };
      void syncEngine.enqueue("presta_check", {
        presta_id: prestaId,
        sens,
        delta: applied,
        ...target,
      });
    },
    [persistSnapshot, prestaId],
  );

  // Codes en cours de vérification : évite le double ajout sur deux scans rapprochés.
  const enVerification = useRef(new Set<string>());

  // Alimente le miroir du parc pour pouvoir valider les codes en Sortie hors ligne.
  useEffect(() => {
    void refreshEquipmentMirror();
  }, []);

  async function handleScan(barcode: string, sens: ChecklistSens) {
    // Le code arrive déjà normalisé de ChecklistView ; on renormalise les deux
    // côtés pour ne pas dépendre de la casse d'un snapshot pris avant la refonte.
    const code = normaliser(barcode);
    const match = allocs.find(
      (a) => normaliser(a.equipment_barcode ?? "") === code,
    );
    if (match) {
      // Scanner un flight pointe tout son contenu d'un coup (case + descendants).
      const { descendantsOf } = buildAllocTree(allocs);
      const descendants = descendantsOf(match);
      if (descendants.length > 0) {
        for (const line of [match, ...descendants]) {
          const cur = sens === "sortie" ? line.quantite_sortie : line.quantite_retournee;
          const tgt = sens === "sortie" ? line.quantite : line.quantite_sortie;
          if (cur < tgt) applyDelta(line, sens, tgt - cur);
        }
      } else {
        applyDelta(match, sens, +1);
      }
      navigator.vibrate?.(40);
      return;
    }
    if (sens !== "sortie") {
      setError(`« ${barcode} » n'est pas dans la prestation.`);
      return;
    }
    // Item non alloué scanné en sortie → ligne ad-hoc (créée serveur à la sync),
    // à condition que le code existe dans le parc : sinon le serveur le refuserait.
    if (enVerification.current.has(code)) return;
    enVerification.current.add(code);
    try {
      const verdict = await verifierCodeSortie(code, {
        enLigne: () => navigator.onLine,
        parCodeBarres: async (c) => {
          try {
            return await api<{ nom: string }>(`/equipments/by-barcode/${encodeURIComponent(c)}`);
          } catch (err) {
            if (err instanceof ApiError && err.status === 404) return null;
            throw err;
          }
        },
        dansMiroir: findByBarcode,
        tailleMiroir: mirrorCount,
      });
      if (verdict.kind === "inconnu") {
        setError(messageInconnu(barcode));
        return;
      }
      setError(null);
      const adhoc: Allocation = {
        id: -Date.now(),
        presta_id: prestaId,
        equipment_id: 0,
        quantite: 1,
        quantite_sortie: 1,
        quantite_retournee: 0,
        statut: "Sorti",
        equipment_nom: verdict.kind === "connu" ? verdict.nom : null,
        equipment_barcode: barcode,
      };
      setAllocs((prev) => {
        const next = [...prev, adhoc];
        void persistSnapshot(next);
        return next;
      });
      void syncEngine.enqueue("presta_check", {
        presta_id: prestaId,
        sens: "sortie",
        delta: 1,
        barcode_uid: barcode,
      });
      navigator.vibrate?.(40);
    } finally {
      enVerification.current.delete(code);
    }
  }

  if (loading) {
    return <p className="py-8 text-center text-sm text-fg-muted">Chargement…</p>;
  }
  if (error && !detail) {
    return (
      <div className="space-y-3 py-8 text-center">
        <p className="text-sm text-danger">{error}</p>
        <Link to="/prestations" className="text-sm text-fg-muted hover:text-fg">
          ← Retour aux prestations
        </Link>
      </div>
    );
  }
  if (!detail) return null;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <Link
          to="/prestations"
          className="inline-flex items-center gap-1 text-xs text-fg-muted"
        >
          <Icon name="arrow_back" className="text-sm" /> Prestations
        </Link>
        <h1 className="text-2xl font-bold">{detail.nom}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUT_STYLE[detail.statut]}`}
          >
            {STATUT_LABEL[detail.statut]}
          </span>
          {/* « Terminée » ne veut pas dire « tout est rentré » : on le signale. */}
          {detail.statut === "Terminee" && anomalies > 0 && (
            <button
              type="button"
              onClick={() => setMode("cloture")}
              className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2.5 py-1 text-xs font-medium text-warning"
            >
              <Icon name="warning" className="text-sm" />
              {anomalies} anomalie{anomalies > 1 ? "s" : ""}
            </button>
          )}
          <p className="text-sm text-fg-muted">
            {detail.type}
            {detail.client_nom ? ` · ${detail.client_nom}` : ""}
            {offline && " · hors-ligne"}
          </p>
        </div>
        {(() => {
          const periode = formatPeriode(detail.date_debut, detail.date_fin);
          if (!periode) return null;
          return (
            <p className="inline-flex items-center gap-1 text-sm text-fg-muted">
              <Icon name="event" className="text-sm" />
              {periode}
            </p>
          );
        })()}
      </header>

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      )}

      {/* Onglets de mode — libellés adaptés au type de presta */}
      <div className="flex border-b border-line">
        {(
          (detail.type === "Interne"
            ? [
                ["info", "Détail"],
                ["sortie", "Réception"],
                ["retour", "Rendu"],
                ["cloture", "Clôture"],
              ]
            : [
                ["info", "Détail"],
                ["sortie", "Sortie"],
                ["retour", "Retour"],
                ["cloture", "Clôture"],
              ]) as [Mode, string][]
        ).map(([m, label]) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`-mb-px h-10 flex-1 border-b-2 text-xs font-medium transition-colors ${
              mode === m ? "border-fg text-fg" : "border-transparent text-fg-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "info" && (
        <DetailView
          detail={detail}
          allocs={allocs}
          canManage={canManage && !offline}
          onReload={load}
        />
      )}
      {mode === "sortie" && (
        <ChecklistView
          sens="sortie"
          prestaType={detail.type}
          allocations={allocs}
          onDelta={(a, d) => applyDelta(a, "sortie", d)}
          onScan={(b) => handleScan(b, "sortie")}
        />
      )}
      {mode === "retour" && (
        <ChecklistView
          sens="retour"
          prestaType={detail.type}
          allocations={allocs}
          onDelta={(a, d) => applyDelta(a, "retour", d)}
          onScan={(b) => handleScan(b, "retour")}
        />
      )}
      {mode === "cloture" && (
        <ClotureView
          prestaId={prestaId}
          statut={detail.statut}
          allocs={allocs}
          canManage={canManage && !offline}
          onClosed={load}
          onError={setError}
          toast={toast}
        />
      )}
    </div>
  );
}

