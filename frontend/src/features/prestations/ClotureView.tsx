import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Allocation, ClotureDecision, StatutPrestation } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Icon } from "@/shared/Icon";
import { fournisseurChips } from "./prestationTree";
import { RapportClotureView } from "./RapportClotureView";

// --- Vue clôture ---------------------------------------------------------

const DECISIONS: { value: ClotureDecision; label: string }[] = [
  { value: "retourne", label: "Retourné" },
  { value: "perdu", label: "Perdu" },
  { value: "casse", label: "Cassé" },
  { value: "ouvert", label: "Laisser ouvert" },
];

export function ClotureView({
  prestaId,
  statut,
  allocs,
  canManage,
  onClosed,
  onError,
  toast,
}: {
  prestaId: number;
  statut: StatutPrestation;
  allocs: Allocation[];
  canManage: boolean;
  onClosed: () => Promise<void>;
  onError: (message: string | null) => void;
  toast: (message: string, kind?: "success" | "error" | "info") => void;
}) {
  const ecarts = useMemo(
    () =>
      allocs.filter(
        (a) =>
          a.id > 0 &&
          a.statut !== "Retourne" &&
          a.quantite_retournee < a.quantite_sortie,
      ),
    [allocs],
  );
  const [decisions, setDecisions] = useState<Record<number, ClotureDecision>>({});
  const [saving, setSaving] = useState(false);
  // Filtre par loueur : trancher les écarts un prestataire à la fois.
  const [filter, setFilter] = useState<string>("tous");

  const hasInterne = ecarts.some((a) => !a.equipment_externe);
  const chips = fournisseurChips(ecarts);
  const filterGroups: [string, string][] = [["tous", "Tous"]];
  if (hasInterne) filterGroups.push(["interne", "Matériel BPM"]);
  for (const c of chips) filterGroups.push([String(c.id), c.nom]);
  const visibleEcarts = ecarts.filter((a) => {
    if (filter === "tous") return true;
    if (filter === "interne") return !a.equipment_externe;
    return a.equipment_externe && String(a.fournisseur_id) === filter;
  });

  async function submit() {
    setSaving(true);
    onError(null);
    try {
      await api(`/prestations/${prestaId}/cloture`, {
        method: "POST",
        body: {
          items: ecarts.map((a) => ({
            allocation_id: a.id,
            decision: decisions[a.id] ?? "ouvert",
          })),
        },
      });
      // On reste sur l'onglet : il affiche maintenant le rapport de clôture.
      await onClosed();
      toast("Prestation clôturée.", "success");
    } catch {
      onError("Clôture impossible. Réessaie une fois en ligne.");
    } finally {
      setSaving(false);
    }
  }

  // Déjà clôturée : pas de bouton re-cliquable, on affiche le bilan.
  if (statut === "Terminee") return <RapportClotureView allocs={allocs} />;

  if (!canManage) {
    return (
      <p className="py-8 text-center text-sm text-fg-muted">
        La clôture nécessite une connexion et le rôle Staff.
      </p>
    );
  }

  if (ecarts.length === 0) {
    return (
      <div className="space-y-3 py-8 text-center">
        <Icon name="task_alt" className="text-4xl text-success" />
        <p className="text-sm">Tout le matériel sorti a été retourné.</p>
        <Button className="w-full" loading={saving} onClick={submit}>
          Clôturer la prestation
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        {ecarts.length} ligne{ecarts.length > 1 ? "s" : ""} avec un écart. Tranche
        chaque cas :
      </p>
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
        {visibleEcarts.map((a) => (
          <li
            key={a.id}
            className="space-y-2 py-3"
          >
            <div>
              <p className="text-sm font-medium">
                {a.equipment_nom ?? a.equipment_barcode ?? `#${a.equipment_id}`}
              </p>
              <p className="text-xs text-fg-muted">
                Manquant : {a.quantite_sortie - a.quantite_retournee} /{" "}
                {a.quantite_sortie}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DECISIONS.map((d) => (
                <button
                  key={d.value}
                  onClick={() =>
                    setDecisions((prev) => ({ ...prev, [a.id]: d.value }))
                  }
                  className={`h-8 rounded-lg border text-xs font-medium transition-colors ${
                    (decisions[a.id] ?? "ouvert") === d.value
                      ? "border-fg bg-fg text-bg"
                      : "border-line text-fg-muted"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <Button className="w-full" loading={saving} onClick={submit}>
        Clôturer la prestation
      </Button>
    </div>
  );
}

