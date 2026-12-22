import { useState, type ReactNode } from "react";
import type { Allocation } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { Repliable } from "@/shared/Repliable";
import { allocsDe, cleNoeud, type Noeud } from "./arbrePresta";
import { BadgeLocation, BadgesAlloc, LigneAlloc } from "./LigneAlloc";
import { nomAlloc, nomAllocAffiche } from "./presta";

type Flight = Extract<Noeud, { kind: "flight" }>;
type Pile = Extract<Noeud, { kind: "pile" }>;

export interface ArbrePrestaProps {
  noeuds: Noeud[];
  /** Ids d'allocation de flights à ouvrir de force (résultat de `filtrerPresta`). */
  ouvertsForces?: Set<number>;
  /** Ligne : complément sous le nom (statut, prix…). */
  complementLigne?: (alloc: Allocation) => ReactNode;
  /** Ligne : zone de droite (supprimer, +/−…). */
  droiteLigne?: (alloc: Allocation) => ReactNode;
  /** Ligne : horodatage du scan qui vient de la compter (elle s'éclaire). */
  eclatLigne?: (alloc: Allocation) => number | undefined;
  /** Ligne : lien du nom (ex. fiche équipement) ; absent = pas cliquable. */
  lienLigne?: (alloc: Allocation) => string | undefined;
  /** Pile : résumé sous le titre (défaut « N unités »). */
  resumePile?: (pile: Pile) => ReactNode;
  /** Pile : actions à côté de l'en-tête. */
  actionsPile?: (pile: Pile) => ReactNode;
  /** Flight : résumé sous le titre (défaut « N articles »). */
  resumeFlight?: (flight: Flight) => ReactNode;
  /** Flight : icône d'état optionnelle, à gauche de l'en-tête. */
  iconeEtatFlight?: (flight: Flight) => ReactNode;
  /** Flight : actions à côté de l'en-tête. */
  actionsFlight?: (flight: Flight) => ReactNode;
}

/**
 * Arbre d'une prestation : flights et piles repliables (repliés par défaut),
 * lignes simples. Ce que chaque écran change est fourni par des fonctions de rendu.
 */
export function ArbrePresta({ noeuds, ouvertsForces, ...rendus }: ArbrePrestaProps) {
  // Ouverture choisie à la main, par clé ; à défaut, ouverture forcée par la recherche.
  const [manuel, setManuel] = useState<Record<string, boolean>>({});
  return (
    <Niveau
      noeuds={noeuds}
      forces={ouvertsForces}
      manuel={manuel}
      basculer={(cle, ouvert) => setManuel((m) => ({ ...m, [cle]: ouvert }))}
      rendus={rendus}
    />
  );
}

type Rendus = Omit<ArbrePrestaProps, "noeuds" | "ouvertsForces">;

interface NiveauProps {
  noeuds: Noeud[];
  forces?: Set<number>;
  manuel: Record<string, boolean>;
  basculer: (cle: string, ouvert: boolean) => void;
  rendus: Rendus;
}

function Niveau({ noeuds, forces, manuel, basculer, rendus }: NiveauProps) {
  return (
    <ul className="divide-y divide-line">
      {noeuds.map((n) => {
        const cle = cleNoeud(n);
        if (n.kind === "ligne") {
          return (
            <LigneAlloc
              key={cle}
              alloc={n.alloc}
              complement={rendus.complementLigne?.(n.alloc)}
              droite={rendus.droiteLigne?.(n.alloc)}
              lien={rendus.lienLigne?.(n.alloc)}
              eclat={rendus.eclatLigne?.(n.alloc)}
            />
          );
        }
        if (n.kind === "pile") {
          return (
            <li key={cle} data-testid={`pile-${n.nom}`}>
              <Repliable
                ouvert={manuel[cle] ?? false}
                onBasculer={(o) => basculer(cle, o)}
                entete={
                  <span className="block">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <Icon name="category" className="flex-none text-base text-fg-muted" />
                      <span className="truncate">{n.nomCourt ?? n.nom}</span>
                      {n.marque && (
                        <span className="truncate font-normal text-fg-muted">· {n.marque}</span>
                      )}
                      {n.unites[0].equipment_externe && <BadgeLocation code={n.fournisseurCode} />}
                    </span>
                    <span className="block pl-[26px] text-xs text-fg-muted">
                      {rendus.resumePile ? rendus.resumePile(n) : `${n.unites.length} unités`}
                    </span>
                  </span>
                }
                actions={rendus.actionsPile?.(n)}
              >
                <ul className="divide-y divide-line border-t border-line pl-4">
                  {n.unites.map((u) => (
                    <LigneAlloc
                      key={u.id}
                      alloc={u}
                      complement={rendus.complementLigne?.(u)}
                      droite={rendus.droiteLigne?.(u)}
                      lien={rendus.lienLigne?.(u)}
                      eclat={rendus.eclatLigne?.(u)}
                    />
                  ))}
                </ul>
              </Repliable>
            </li>
          );
        }
        const ouvert = manuel[cle] ?? forces?.has(n.alloc.id) ?? false;
        const nbArticles = allocsDe(n).length - 1;
        return (
          <li key={cle} data-testid={`flight-${nomAlloc(n.alloc)}`}>
            <Repliable
              ouvert={ouvert}
              onBasculer={(o) => basculer(cle, o)}
              entete={
                <span className="flex items-center gap-3">
                  {rendus.iconeEtatFlight?.(n)}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      {/* Caisse pleine = repliée. */}
                      <Icon
                        name="inventory_2"
                        filled={!ouvert}
                        className="flex-none text-base text-fg-muted"
                      />
                      <span className="min-w-0 flex-1 truncate">{nomAllocAffiche(n.alloc)}</span>
                      <BadgesAlloc alloc={n.alloc} />
                    </span>
                    <span className="block pl-[26px] text-xs text-fg-muted">
                      {rendus.resumeFlight
                        ? rendus.resumeFlight(n)
                        : `${nbArticles} article${nbArticles > 1 ? "s" : ""}`}
                    </span>
                  </span>
                </span>
              }
              actions={rendus.actionsFlight?.(n)}
            >
              <div className="border-t border-line pl-4">
                <Niveau
                  noeuds={n.enfants}
                  forces={forces}
                  manuel={manuel}
                  basculer={basculer}
                  rendus={rendus}
                />
              </div>
            </Repliable>
          </li>
        );
      })}
    </ul>
  );
}
