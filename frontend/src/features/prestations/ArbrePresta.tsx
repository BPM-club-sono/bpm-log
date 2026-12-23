import type { ReactNode } from "react";
import { BadgeHs, BadgeLocation } from "@/features/materiel/Badges";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { useOuverts } from "@/features/materiel/useOuverts";
import type { Allocation } from "@/lib/types";
import { allocsDe, cleNoeud, type Noeud } from "./arbrePresta";
import { BadgesAlloc } from "./BadgesAlloc";
import { estHs, nomAlloc, nomAllocAffiche } from "./presta";

export type Flight = Extract<Noeud, { kind: "flight" }>;
export type Pile = Extract<Noeud, { kind: "pile" }>;

export interface ArbrePrestaProps {
  noeuds: Noeud[];
  /** Ids d'allocation de flights à ouvrir de force (résultat de `filtrerPresta`). */
  ouvertsForces?: Set<number>;
  /** Ligne : complément sous le nom (statut, prix…). */
  complementLigne?: (alloc: Allocation) => ReactNode;
  /** Ligne : zone de droite. `enfant` : unité d'une pile ou contenu d'un flight. */
  droiteLigne?: (alloc: Allocation, enfant: boolean) => ReactNode;
  /** Ligne : icône de la colonne de gauche. */
  iconeLigne?: (alloc: Allocation) => ReactNode;
  /** Ligne : horodatage du scan qui vient de la compter (elle s'éclaire). */
  eclatLigne?: (alloc: Allocation) => number | undefined;
  /** Ligne : lien du nom (ex. fiche équipement) ; absent = pas cliquable. */
  lienLigne?: (alloc: Allocation) => string | undefined;
  /** Pile : résumé sous le titre (défaut « N unités »). */
  resumePile?: (pile: Pile) => ReactNode;
  /** Pile : zone de droite. `enfant` : pile rangée dans un flight. */
  actionsPile?: (pile: Pile, enfant: boolean) => ReactNode;
  /** Flight : résumé sous le titre (défaut « N articles »). */
  resumeFlight?: (flight: Flight) => ReactNode;
  /** Flight : zone de droite. */
  actionsFlight?: (flight: Flight, enfant: boolean) => ReactNode;
}

/**
 * Arbre d'une prestation : flights et piles repliables (repliés par défaut),
 * lignes simples. Ce que chaque écran change est fourni par des fonctions de rendu.
 */
export function ArbrePresta({ noeuds, ouvertsForces, ...rendus }: ArbrePrestaProps) {
  // Ouverture choisie à la main, par clé ; à défaut, ouverture forcée par la recherche.
  const { ouverts, basculer } = useOuverts();
  if (noeuds.length === 0) return null;
  return (
    <div className="liste">
      <Niveau
        noeuds={noeuds}
        forces={ouvertsForces}
        manuel={ouverts}
        basculer={basculer}
        rendus={rendus}
        enfant={false}
      />
    </div>
  );
}

interface NiveauProps {
  noeuds: Noeud[];
  forces?: Set<number>;
  manuel: Record<string, boolean>;
  basculer: (cle: string, ouvert: boolean) => void;
  rendus: Omit<ArbrePrestaProps, "noeuds" | "ouvertsForces">;
  enfant: boolean;
}

/** Une unité HS dans un groupe replié doit se voir sans le déplier. */
function HsDedans({ allocs }: { allocs: Allocation[] }) {
  const n = allocs.filter(estHs).length;
  return n > 0 ? <BadgeHs label={`${n} HS`} /> : null;
}

function Niveau({ noeuds, forces, manuel, basculer, rendus, enfant }: NiveauProps) {
  const ligne = (a: Allocation, dedans: boolean) => (
    <LigneMateriel
      key={a.id}
      testid={`ligne-${nomAlloc(a)}`}
      titre={nomAllocAffiche(a)}
      icone={rendus.iconeLigne?.(a)}
      sous={
        <>
          <BadgesAlloc alloc={a} />
          {rendus.complementLigne?.(a)}
        </>
      }
      droite={rendus.droiteLigne?.(a, dedans)}
      lien={rendus.lienLigne?.(a)}
      eclat={rendus.eclatLigne?.(a)}
    />
  );
  return (
    <ul className="divide-y divide-line">
      {noeuds.map((n) => {
        const cle = cleNoeud(n);
        if (n.kind === "ligne") return ligne(n.alloc, enfant);
        if (n.kind === "pile") {
          return (
            <LigneMateriel
              key={cle}
              testid={`pile-${n.nom}`}
              titre={n.nomCourt ?? n.nom}
              sous={
                <>
                  <HsDedans allocs={n.unites} />
                  {n.unites[0].equipment_externe && <BadgeLocation code={n.fournisseurCode} />}
                  <span>{rendus.resumePile ? rendus.resumePile(n) : `${n.unites.length} unités`}</span>
                </>
              }
              droite={rendus.actionsPile?.(n, enfant)}
              ouvert={manuel[cle] ?? false}
              onBasculer={(o) => basculer(cle, o)}
              contenu={
                <ul className="divide-y divide-line">{n.unites.map((u) => ligne(u, true))}</ul>
              }
            />
          );
        }
        const nbArticles = allocsDe(n).length - 1;
        return (
          <LigneMateriel
            key={cle}
            testid={`flight-${nomAlloc(n.alloc)}`}
            titre={nomAllocAffiche(n.alloc)}
            sous={
              <>
                <HsDedans allocs={allocsDe(n)} />
                {n.alloc.equipment_externe && <BadgeLocation code={n.alloc.fournisseur_code} />}
                <span>
                  {rendus.resumeFlight
                    ? rendus.resumeFlight(n)
                    : `${nbArticles} article${nbArticles > 1 ? "s" : ""}`}
                </span>
              </>
            }
            droite={rendus.actionsFlight?.(n, enfant)}
            eclat={rendus.eclatLigne?.(n.alloc)}
            ouvert={manuel[cle] ?? forces?.has(n.alloc.id) ?? false}
            onBasculer={(o) => basculer(cle, o)}
            contenu={
              <Niveau
                noeuds={n.enfants}
                forces={forces}
                manuel={manuel}
                basculer={basculer}
                rendus={rendus}
                enfant
              />
            }
          />
        );
      })}
    </ul>
  );
}
