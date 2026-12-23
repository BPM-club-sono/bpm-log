import { useMemo } from "react";
import type { Allocation } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { NombreSeul } from "@/shared/Quantite";
import { BadgesAlloc } from "./BadgesAlloc";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { nomAlloc, nomAllocAffiche } from "./presta";
import { rapportCloture, type LigneRapport } from "./rapportCloture";

// --- Rapport de clôture -------------------------------------------------

export function RapportClotureView({ allocs }: { allocs: Allocation[] }) {
  const rapport = useMemo(() => rapportCloture(allocs), [allocs]);

  if (rapport.anomalies === 0) {
    return (
      <p className="flex items-center gap-2 text-sm">
        <Icon name="task_alt" className="text-xl text-success-fg" />
        Prestation clôturée : tout le matériel est rentré.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <p className="flex gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-warning-fg">
        <Icon name="warning" className="flex-none text-xl" />
        <span>
          Clôturée avec {rapport.anomalies} anomalie{rapport.anomalies > 1 ? "s" : ""} : du matériel
          n'est pas rentré en état.
        </span>
      </p>
      <RapportSection
        titre="Perdus"
        aide="Équipement passé en « Perdu »."
        icon="search_off"
        accent="text-fg-muted"
        lignes={rapport.perdus}
      />
      <RapportSection
        titre="Cassés"
        aide="Équipement passé en panne, ticket de réparation ouvert."
        icon="error"
        accent="text-danger-fg"
        lignes={rapport.casses}
      />
      <RapportSection
        titre="Laissés en suspens"
        aide="Pas encore rentrés ni tranchés : l'écart reste à régler."
        icon="hourglass_empty"
        accent="text-warning-fg"
        lignes={rapport.enSuspens}
      />
    </div>
  );
}

function RapportSection({
  titre,
  aide,
  icon,
  accent,
  lignes,
}: {
  titre: string;
  aide: string;
  icon: string;
  accent: string;
  lignes: LigneRapport[];
}) {
  if (lignes.length === 0) return null;
  return (
    <section>
      <h2 className="titre-section">
        {titre} ({lignes.length})
      </h2>
      <p className="mb-2 text-sm text-fg-muted">{aide}</p>
      <ul className="liste">
        {lignes.map(({ alloc: a, manquant }) => (
          <LigneMateriel
            key={a.id}
            testid={`ligne-${nomAlloc(a)}`}
            titre={nomAllocAffiche(a)}
            icone={<Icon name={icon} className={`text-xl ${accent}`} />}
            sous={
              <>
                <BadgesAlloc alloc={a} />
                <span>{[a.equipment_barcode, a.fournisseur_nom].filter(Boolean).join(", ")}</span>
              </>
            }
            lien={`/inventaire/${a.equipment_id}`}
            droite={<NombreSeul valeur={manquant} />}
          />
        ))}
      </ul>
    </section>
  );
}
