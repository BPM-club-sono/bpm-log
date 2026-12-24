import { Component, useMemo, type ReactNode } from "react";
import type { LignePlan } from "@/lib/types";
import { Button } from "@/shared/Button";
import { cleLigne } from "../planMvr";
import { ETATS, estPartagee, etatsPieces, type EtatPiece } from "./etats";
import type { ScenePlan } from "./scenePlan";
import type { Structure } from "./useStructure";

/** La structure en 3D, avec le type choisi et la légende. Sans 3D : une phrase. */
export function StructurePlan({
  structure,
  lignes,
  courante,
  onChoisir,
}: {
  structure: Structure;
  lignes: LignePlan[];
  courante: LignePlan | null;
  onChoisir: (cle: string) => void;
}) {
  if (structure.etat === "absente") {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-fg-muted">
        <p>Pas de vue de la structure. {structure.raison}</p>
        {structure.reessayer && (
          <Button variant="ghost" onClick={structure.reessayer}>
            Réessayer
          </Button>
        )}
      </div>
    );
  }
  return (
    <section
      aria-label="Structure"
      className="flex h-full flex-col overflow-hidden rounded-2xl bg-surface shadow-card"
    >
      {structure.etat === "attente" ? (
        <p role="status" className="m-auto text-sm text-fg-muted">
          Chargement de la structure…
        </p>
      ) : (
        <Garde onErreur={structure.perdue}>
          <Titre scene={structure.scene} courante={courante} />
          <div className="min-h-0 flex-1">
            <structure.Vue3D
              scene={structure.scene}
              lignes={lignes}
              courante={courante && cleLigne(courante)}
              onChoisir={onChoisir}
              onPerdu={structure.perdue}
            />
          </div>
          <Legende scene={structure.scene} lignes={lignes} />
        </Garde>
      )}
    </section>
  );
}

function Titre({ scene, courante }: { scene: ScenePlan; courante: LignePlan | null }) {
  const pieces = courante
    ? scene.objets.filter((o) => cleLigne(o) === cleLigne(courante))
    : [];
  if (!courante) return null;
  const n = pieces.length;
  const notes = [
    pieces.some((o) => o.boite) && "sans modèle 3D dans le fichier, une boîte en tient lieu",
    estPartagee(courante) && "pièces identiques, à répartir comme tu veux",
  ].filter(Boolean);
  return (
    <div className="px-4 pt-3">
      <p className="break-words font-medium">
        {courante.nom}{" "}
        <span className="font-normal text-fg-muted">
          · {n === 0 ? "introuvable dans la structure" : `${n} pièce${n > 1 ? "s repérées" : " repérée"}`}
        </span>
      </p>
      {notes.map((note) => (
        <p key={String(note)} className="text-xs text-fg-muted">
          {String(note).replace(/^./, (c) => c.toUpperCase())}.
        </p>
      ))}
    </div>
  );
}

const ORDRE: EtatPiece[] = ["bpm", "fournisseur", "choisir", "indicatif", "decor"];

/** Seulement les états présents. */
function Legende({ scene, lignes }: { scene: ScenePlan; lignes: LignePlan[] }) {
  const presents = useMemo(() => new Set(etatsPieces(lignes, scene.objets)), [lignes, scene]);
  return (
    <ul
      aria-label="Couleurs de la structure"
      className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-fg-muted"
    >
      {ORDRE.filter((e) => presents.has(e)).map((e) => (
        <li key={e} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2.5 w-2.5 rounded-sm"
            style={{ background: `var(${ETATS[e].variable})` }}
          />
          {ETATS[e].label}
        </li>
      ))}
    </ul>
  );
}

/** Une panne de la 3D reste dans son cadre : l'écran de choix continue. */
class Garde extends Component<{ onErreur: () => void; children: ReactNode }, { panne: boolean }> {
  state = { panne: false };
  static getDerivedStateFromError() {
    return { panne: true };
  }
  componentDidCatch() {
    this.props.onErreur();
  }
  render() {
    return this.state.panne ? null : this.props.children;
  }
}
