import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { db } from "@/lib/db";
import type { Allocation, ClotureDecision, StatutPrestation } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Choix } from "@/shared/Champ";
import { Icon } from "@/shared/Icon";
import { FiltresPresta } from "./FiltresPresta";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { BadgesAlloc } from "./BadgesAlloc";
import { nomAlloc, nomAllocAffiche } from "./presta";
import { RapportClotureView } from "./RapportClotureView";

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

  // Clôturer avec des pointages encore en file les ferait refuser par le serveur.
  const enFile =
    useLiveQuery(
      () =>
        db.sync_queue
          .where("synced_at")
          .equals("")
          .filter((i) => i.type === "presta_check" && i.payload.presta_id === prestaId)
          .count(),
      [prestaId],
    ) ?? 0;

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
      // On reste sur l'écran : il affiche maintenant le bilan.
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

  const sorti = allocs.some((a) => a.quantite_sortie > 0);

  return (
    <div className="space-y-4">
      {ecarts.length === 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <Icon
            name={sorti ? "task_alt" : "info"}
            className={`text-xl ${sorti ? "text-success-fg" : "text-fg-muted"}`}
          />
          {sorti ? "Tout le matériel sorti a été retourné." : "Aucun matériel n'est sorti."}
        </p>
      ) : (
        <>
          <p className="text-sm text-fg-muted">
            {ecarts.length} ligne{ecarts.length > 1 ? "s" : ""} avec un écart. Dis ce qu'il en est :
          </p>
          <FiltresPresta options={options} valeur={filter} onChange={setFilter} />
          <ul className="liste">
            {visibleEcarts.map((a) => (
              <li key={a.id} data-testid={`ligne-${nomAlloc(a)}`} className="space-y-3 p-4">
                <div>
                  <p className="break-words font-medium leading-5">{nomAllocAffiche(a)}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-fg-muted">
                    <BadgesAlloc alloc={a} />
                    Manquant : {a.quantite_sortie - a.quantite_retournee} / {a.quantite_sortie}
                  </p>
                </div>
                <Choix
                  label={`Décision pour ${nomAllocAffiche(a)}`}
                  options={DECISIONS}
                  valeur={decisions[a.id] ?? "ouvert"}
                  onChange={(d) => setDecisions((prev) => ({ ...prev, [a.id]: d }))}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {enFile > 0 && (
        <p className="flex items-start gap-2 text-sm text-fg-muted">
          <Icon name="sync" className="flex-none text-xl" />
          {enFile} pointage{enFile > 1 ? "s" : ""} pas encore envoyé{enFile > 1 ? "s" : ""}. Tu
          pourras clôturer après la synchro.
        </p>
      )}
      <Button className="w-full" loading={saving} disabled={enFile > 0} onClick={submit}>
        Clôturer la prestation
      </Button>
    </div>
  );
}
