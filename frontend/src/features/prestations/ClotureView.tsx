import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Allocation, ClotureDecision, StatutPrestation } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Icon } from "@/shared/Icon";
import { FiltresPresta } from "./FiltresPresta";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { LigneAlloc } from "./LigneAlloc";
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

  const options = useMemo(() => optionsFiltre(ecarts), [ecarts]);
  const visibleEcarts = useMemo(
    () => filtrerPresta(ecarts, { filtre: filter, q: "" }).visibles,
    [ecarts, filter],
  );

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
        <Icon name="task_alt" className="text-4xl text-success-fg" />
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
      <FiltresPresta options={options} valeur={filter} onChange={setFilter} />
      <ul className="divide-y divide-line">
        {visibleEcarts.map((a) => (
          <LigneAlloc
            key={a.id}
            alloc={a}
            complement={
              <>
                <p className="text-xs text-fg-muted">
                  Manquant : {a.quantite_sortie - a.quantite_retournee} /{" "}
                  {a.quantite_sortie}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {DECISIONS.map((d) => (
                    <button
                      key={d.value}
                      onClick={() =>
                        setDecisions((prev) => ({ ...prev, [a.id]: d.value }))
                      }
                      className={`h-11 rounded-xl border text-sm font-medium transition-colors ${
                        (decisions[a.id] ?? "ouvert") === d.value
                          ? "border-accent-fg bg-accent-soft text-accent-fg"
                          : "border-line-strong text-fg-muted"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </>
            }
          />
        ))}
      </ul>
      <Button className="w-full" loading={saving} onClick={submit}>
        Clôturer la prestation
      </Button>
    </div>
  );
}
