import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { Allocation } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { rapportCloture, type LigneRapport } from "./rapportCloture";

// --- Rapport de clôture -------------------------------------------------

export function RapportClotureView({ allocs }: { allocs: Allocation[] }) {
  const rapport = useMemo(() => rapportCloture(allocs), [allocs]);

  if (rapport.anomalies === 0) {
    return (
      <div className="space-y-3 py-8 text-center">
        <Icon name="task_alt" className="text-4xl text-success" />
        <p className="text-sm">Prestation clôturée : tout le matériel est rentré.</p>
        <p className="text-xs text-fg-muted">
          Pour ajouter un oubli, rouvre-la depuis l'onglet Détail.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3">
        <Icon name="warning" className="text-xl text-warning" />
        <div className="min-w-0">
          <p className="text-sm font-medium">
            Clôturée avec {rapport.anomalies} anomalie
            {rapport.anomalies > 1 ? "s" : ""}
          </p>
          <p className="text-xs text-fg-muted">
            Du matériel n'est pas rentré en état. Chaque ligne renvoie à la fiche de
            l'équipement et à son historique.
          </p>
        </div>
      </div>
      <RapportSection
        titre="Perdus"
        aide="Équipement passé en « Perdu »."
        icon="search_off"
        accent="text-danger"
        lignes={rapport.perdus}
      />
      <RapportSection
        titre="Cassés"
        aide="Équipement passé en panne, ticket de réparation ouvert."
        icon="build"
        accent="text-warning"
        lignes={rapport.casses}
      />
      <RapportSection
        titre="Laissés en suspens"
        aide="Pas encore rentrés ni tranchés : l'écart reste à régler."
        icon="hourglass_empty"
        accent="text-warning"
        lignes={rapport.enSuspens}
      />
      <p className="text-xs text-fg-muted">
        Pour ajouter un oubli, rouvre la prestation depuis l'onglet Détail.
      </p>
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
    <section className="space-y-1">
      <h2 className={`flex items-center gap-1.5 text-sm font-semibold ${accent}`}>
        <Icon name={icon} className="text-base" />
        {titre} ({lignes.length})
      </h2>
      <p className="text-xs text-fg-muted">{aide}</p>
      <ul className="divide-y divide-line">
        {lignes.map(({ alloc: a, manquant }) => (
          <li key={a.id}>
            <Link
              to={`/inventaire/${a.equipment_id}`}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {a.equipment_nom ?? a.equipment_barcode ?? `#${a.equipment_id}`}
                </p>
                <p className="truncate text-xs text-fg-muted">
                  {[a.equipment_barcode, a.fournisseur_nom].filter(Boolean).join(" · ")}
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-1 text-xs text-fg-muted">
                {manquant > 1 && `×${manquant}`}
                <Icon name="chevron_right" className="text-base" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
