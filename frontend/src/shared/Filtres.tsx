import type { ReactNode } from "react";
import { Button } from "./Button";
import { Feuille } from "./Feuille";
import { Icon } from "./Icon";
import { Puce, Puces } from "./Puce";

/** Les pièces du filtre, communes au Parc et aux prestations : un bouton à droite de la
 *  recherche, une feuille, et sur la page les seuls filtres actifs. */

export function BoutonFiltres({ nb, onClick }: { nb: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={nb === 0 ? "Filtrer" : `Filtrer, ${nb} filtre${nb > 1 ? "s actifs" : " actif"}`}
      title="Filtrer"
      aria-haspopup="dialog"
      onClick={onClick}
      className={`relative flex h-11 w-11 flex-none items-center justify-center rounded-xl border transition-colors ${
        nb > 0
          ? "border-accent-fg bg-accent-soft text-accent-fg"
          : "border-line-strong hover:bg-surface-muted"
      }`}
    >
      <Icon name="filter_list" className="text-2xl" />
      {nb > 0 && (
        <span
          aria-hidden
          className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-bold tabular-nums text-accent-on"
        >
          {nb}
        </span>
      )}
    </button>
  );
}

export interface FiltreActif {
  cle: string;
  label: string;
  retirer: () => void;
}

/** Ce qui est actif reste visible sur la page et s'y retire d'un toucher. */
export function FiltresActifs({ actifs }: { actifs: FiltreActif[] }) {
  if (actifs.length === 0) return null;
  return (
    <Puces label="Filtres actifs">
      {actifs.map((a) => (
        <Puce
          key={a.cle}
          active
          retirable
          aria-label={`Retirer le filtre ${a.label}`}
          onClick={a.retirer}
        >
          {a.label}
        </Puce>
      ))}
    </Puces>
  );
}

/** Chaque choix s'applique tout de suite : la liste change derrière, et `voir` dit combien
 *  il en reste. */
export function FeuilleFiltres({
  ouverte,
  titre,
  voir,
  actif,
  onEffacer,
  onFermer,
  children,
}: {
  ouverte: boolean;
  titre: string;
  /** « Voir 12 équipements ». */
  voir: string;
  actif: boolean;
  onEffacer: () => void;
  onFermer: () => void;
  children: ReactNode;
}) {
  return (
    <Feuille
      ouverte={ouverte}
      titre={titre}
      onFermer={onFermer}
      voileFerme
      hauteurFixe
      pied={
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onEffacer} disabled={!actif}>
            Tout effacer
          </Button>
          <Button onClick={onFermer} className="flex-1 tabular-nums">
            {voir}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">{children}</div>
    </Feuille>
  );
}

export interface OptionFiltre<V extends string = string> {
  value: V;
  label: string;
  active: boolean;
  /** Ce qu'il resterait en touchant l'option, les autres filtres restant posés. */
  nb?: number;
}

export function SectionPuces<V extends string>({
  titre,
  options,
  onBasculer,
}: {
  titre: string;
  options: OptionFiltre<V>[];
  onBasculer: (value: V) => void;
}) {
  if (options.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{titre}</h3>
      <Puces label={titre} toutVoir>
        {options.map((o) => (
          <Puce
            key={o.value}
            active={o.active}
            nombre={o.nb}
            onClick={() => onBasculer(o.value)}
          >
            {o.label}
          </Puce>
        ))}
      </Puces>
    </section>
  );
}
