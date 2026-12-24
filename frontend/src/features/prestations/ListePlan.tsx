import { useMemo } from "react";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import type { LignePlan } from "@/lib/types";
import { Badge } from "@/shared/Badge";
import { Icon } from "@/shared/Icon";
import { cleLigne, destinations, grouperPlan, iconeLigne } from "./planMvr";
import { useSelectionPlan } from "./selectionPlan";

/** Les types du plan, groupés par genre, chacun avec sa destination. */
export function ListePlan({ lignes }: { lignes: LignePlan[] }) {
  const { courante, selectionner } = useSelectionPlan();
  const groupes = useMemo(() => grouperPlan(lignes), [lignes]);
  const cleCourante = courante && cleLigne(courante);
  // Un seul arrêt de tabulation dans la liste : la ligne courante, ou la première montrée.
  const arret = lignes.some((l) => cleLigne(l) === cleCourante)
    ? cleCourante
    : lignes[0] && cleLigne(lignes[0]);

  return groupes.map((g) => (
    <section key={g.genre} className="space-y-2">
      <h2 className="text-sm font-medium text-fg-muted">
        {g.titre} · {g.lignes.reduce((n, l) => n + l.prevu, 0)}
      </h2>
      {/* La ligne courante entière, colonne des quantités comprise : fond et liseré. */}
      <ul className="liste [&>li:has([aria-current])_.bg-surface-muted]:bg-surface [&>li:has([aria-current])]:bg-accent-soft [&>li:has([aria-current])]:shadow-[inset_4px_0_0_var(--accent-fg)]">
        {g.lignes.map((l) => {
          const cle = cleLigne(l);
          return (
            <LigneMateriel
              key={cle}
              titre={l.nom}
              sous={<SousLigne ligne={l} />}
              icone={<Icon name={iconeLigne(l)} className="text-xl" />}
              droite={
                <span className="w-10 text-right text-base font-semibold tabular-nums">
                  {l.prevu}
                </span>
              }
              onOuvrir={() => selectionner(cle)}
              bouton={{
                "aria-current": cle === cleCourante ? "true" : undefined,
                "data-cle": cle,
                tabIndex: cle === arret ? 0 : -1,
                // Le survol ne doit pas effacer le fond de la ligne courante.
                className: "scroll-my-4 aria-[current=true]:!bg-transparent",
              }}
            />
          );
        })}
      </ul>
    </section>
  ));
}

function SousLigne({ ligne: l }: { ligne: LignePlan }) {
  return (
    <>
      {destinations(l).map((e) => (
        <Badge key={e.label} {...e} />
      ))}
      {l.genre === "ecran" && l.prevu > 0 && (
        <span>
          {l.objets} écran{l.objets > 1 ? "s" : ""} en dalles
        </span>
      )}
      {l.illisibles > 0 && (
        <span>
          {l.illisibles} écran{l.illisibles > 1 ? "s" : ""} sans dimensions, à compter à la main
        </span>
      )}
      {l.en_trop > 0 && <span>{l.en_trop} de plus dans la prestation que sur le plan</span>}
      {l.repartition_perimee && <span className="text-warning-fg">Répartition recalculée</span>}
    </>
  );
}
