import { useState } from "react";
import { EquipmentForm } from "@/features/equipment/EquipmentForm";
import { Feuille } from "@/shared/Feuille";
import { Icon } from "@/shared/Icon";

/** « Créer « texte » » en bas des résultats : la fiche va au parc et dans la prestation. */
export function NouvelleFiche({
  prestaId,
  q,
  onCree,
}: {
  prestaId: number;
  q: string;
  onCree: () => Promise<unknown>;
}) {
  const [ouverte, setOuverte] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOuverte(true)}
        className="appui flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium text-accent-fg hover:bg-accent-soft"
      >
        <Icon name="add" className="text-xl" />
        <span className="min-w-0 truncate">
          {q ? `Créer « ${q} » comme nouvelle fiche…` : "Créer une nouvelle fiche…"}
        </span>
      </button>
      <Feuille ouverte={ouverte} titre="Nouvelle fiche" onFermer={() => setOuverte(false)}>
        <p className="mb-3 text-sm text-fg-muted">
          Crée la fiche au parc et l'ajoute à la prestation.
        </p>
        <EquipmentForm
          externeDefault
          nomDefault={q}
          prestaId={prestaId}
          submitLabel="Créer et ajouter"
          onCreated={async () => {
            setOuverte(false);
            await onCree();
          }}
        />
      </Feuille>
    </>
  );
}
