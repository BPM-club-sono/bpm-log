import { useEffect, useMemo, useRef, useState } from "react";
import type { Allocation, TypePrestation } from "@/lib/types";
import { normaliser } from "@/lib/barcode";
import { vibrer } from "@/lib/mouvement";
import { Icon } from "@/shared/Icon";
import { Saut } from "@/shared/Saut";
import { ArbrePresta } from "./ArbrePresta";
import { arbrePresta, progression, type Noeud } from "./arbrePresta";
import { FiltresPresta } from "./FiltresPresta";
import { codeExact, filtrerPresta, optionsFiltre } from "./filtrePresta";
import { deltaPile, deltasFlight, type Delta, type RetourScan } from "./pointage";
import { current, target, type ChecklistSens } from "./presta";


interface PointageViewProps {
  sens: ChecklistSens;
  prestaType: TypePrestation;
  allocations: Allocation[];
  /** Applique un delta unitaire (+1 / -1 ou plus) sur une allocation. */
  onDelta: (alloc: Allocation, delta: number) => void;
  /**
   * Entrée dans la barre sur un code exact (ou sans aucun résultat de recherche) :
   * pointage de la bonne ligne (ou ligne ad hoc en sortie).
   */
  onScan: (barcode: string) => void;
  /** Résultat du dernier scan, à montrer sous la barre. */
  retourScan?: RetourScan | null;
}

type Flight = Extract<Noeud, { kind: "flight" }>;
type Pile = Extract<Noeud, { kind: "pile" }>;

/** Libellé adapté : matériel loué = réception/rendu, matériel BPM = sortie/retour. */
function actionLabel(externe: boolean, sens: ChecklistSens): string {
  if (sens === "sortie") return externe ? "reçu" : "sorti";
  return externe ? "rendu" : "retourné";
}

/** Verbe d'action pour le bouton « pointer tout le flight ». */
function flightVerb(externe: boolean, sens: ChecklistSens): string {
  if (sens === "sortie") return externe ? "Recevoir" : "Sortir";
  return externe ? "Rendre" : "Retourner";
}

function trouverFlight(noeuds: Noeud[], id: number): Flight | null {
  for (const n of noeuds) {
    if (n.kind !== "flight") continue;
    if (n.alloc.id === id) return n;
    const dans = trouverFlight(n.enfants, id);
    if (dans) return dans;
  }
  return null;
}

const BTN =
  "touche flex h-11 w-11 items-center justify-center rounded-lg border border-line-strong text-fg disabled:opacity-30";

export function PointageView({
  sens,
  prestaType,
  allocations,
  onDelta,
  onScan,
  retourScan = null,
}: PointageViewProps) {
  const [saisie, setSaisie] = useState("");
  const [filtre, setFiltre] = useState("tous");

  // Presta interne : on ne pointe que le matériel loué (le matériel BPM interne
  // reste listé dans l'onglet Détail, pas dans le flux de réception/rendu).
  const base = useMemo(
    () => (prestaType === "Interne" ? allocations.filter((a) => a.equipment_externe) : allocations),
    [prestaType, allocations],
  );

  const options = optionsFiltre(base);
  const recherche = saisie.trim() !== "";
  const { visibles, ouvertsForces } = filtrerPresta(base, { filtre, q: saisie });
  const noeuds = arbrePresta(visibles);
  // Compteur : sur la liste filtrée par loueur mais pas par le texte.
  const { visibles: sansTexte } = filtrerPresta(base, { filtre, q: "" });
  // Un flight se pointe et se mesure en entier, même si la recherche n'en montre
  // qu'une partie : on retrouve son nœud complet dans l'arbre sans filtre texte.
  const arbreComplet = arbrePresta(sansTexte);
  const complet = (f: Flight): Flight => trouverFlight(arbreComplet, f.alloc.id) ?? f;
  const restantes = sansTexte.reduce(
    (s, a) => s + Math.max(0, target(a, sens) - current(a, sens)),
    0,
  );

  // Un scan réussi laisse vite la place au compte ; un refus reste jusqu'au scan suivant.
  const [scanLu, setScanLu] = useState(0);
  useEffect(() => {
    if (!retourScan?.ok) return;
    const t = setTimeout(() => setScanLu(retourScan.t), 4000);
    return () => clearTimeout(t);
  }, [retourScan]);
  const scan = retourScan && retourScan.t !== scanLu ? retourScan : null;

  // Dernière unité pointée : le seul moment qui se fête. Changer de loueur peut aussi
  // amener le compte à zéro, sans que rien n'ait été fini.
  const fini = sansTexte.length > 0 && restantes === 0;
  const avant = useRef({ filtre, restantes });
  useEffect(() => {
    const a = avant.current;
    avant.current = { filtre, restantes };
    if (fini && a.filtre === filtre && a.restantes > 0) vibrer("fini");
  }, [filtre, restantes, fini]);

  function appliquer(deltas: Delta[]) {
    for (const d of deltas) onDelta(d.alloc, d.delta);
  }

  /** Entrée (aussi envoyée par une douchette après un scan). */
  function valider() {
    const code = normaliser(saisie);
    if (!code) return;
    const exact = codeExact(allocations, saisie) !== null;
    // Texte qui correspond à une ligne de la presta (même masquée par un chip) :
    // on garde le filtre, aucun ajout parasite.
    if (!exact && filtrerPresta(base, { filtre: "tous", q: saisie }).visibles.length > 0) return;
    onScan(code);
    setSaisie("");
  }

  const complementLigne = (a: Allocation) => {
    const val = current(a, sens);
    const tgt = target(a, sens);
    const fait = tgt > 0 && val >= tgt;
    return (
      <p className={`mt-0.5 text-xs ${fait ? "text-success-fg" : "text-fg-muted"}`}>
        {val}/{tgt} {actionLabel(!!a.equipment_externe, sens)}
      </p>
    );
  };

  const droiteLigne = (a: Allocation) => {
    const val = current(a, sens);
    return (
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onDelta(a, -1)}
          aria-label="Retirer un"
          disabled={val <= 0}
          className={BTN}
        >
          <Icon name="remove" className="text-lg" />
        </button>
        <Saut valeur={val} className="w-6 text-center text-sm font-semibold tabular-nums">{val}</Saut>
        <button
          type="button"
          onClick={() => onDelta(a, +1)}
          aria-label="Pointer un"
          disabled={val >= target(a, sens)}
          className={BTN}
        >
          <Icon name="add" className="text-lg" />
        </button>
      </div>
    );
  };

  const resumePile = (p: Pile) => {
    const { fait, total } = progression(p, sens);
    return (
      <span className={fait === total ? "font-semibold text-success-fg" : undefined}>
        {fait === total && <Icon name="check_circle" className="mr-1 align-middle text-sm" />}
        {fait}/{total} {actionLabel(!!p.unites[0].equipment_externe, sens)}s
      </span>
    );
  };

  const actionsPile = (p: Pile) => {
    const moins = deltaPile(p.unites, sens, -1);
    const plus = deltaPile(p.unites, sens, 1);
    return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        onClick={() => moins && appliquer([moins])}
        aria-label={`Retirer un ${p.nom}`}
        disabled={moins === null}
        className={BTN}
      >
        <Icon name="remove" className="text-lg" />
      </button>
      <button
        type="button"
        onClick={() => plus && appliquer([plus])}
        aria-label={`Pointer un ${p.nom}`}
        disabled={plus === null}
        className={BTN}
      >
        <Icon name="add" className="text-lg" />
      </button>
    </div>
    );
  };

  /** Complet = tous les articles ET la caisse pointés. */
  const flightComplet = (f: Flight) => {
    f = complet(f);
    const { fait, total } = progression(f, sens);
    return fait === total && current(f.alloc, sens) >= target(f.alloc, sens);
  };

  const iconeEtatFlight = (f: Flight) => {
    f = complet(f);
    const { fait, total } = progression(f, sens);
    const caisse = current(f.alloc, sens) >= target(f.alloc, sens);
    // 4 états : vide / partiel / articles OK mais caisse non pointée / complet.
    const etat =
      fait === 0 && !caisse
        ? { name: "radio_button_unchecked", filled: false, cls: "text-fg-muted" }
        : fait < total
          ? { name: "indeterminate_check_box", filled: false, cls: "text-warning-fg" }
          : !caisse
            ? { name: "circle", filled: true, cls: "text-warning-fg" }
            : { name: "check_circle", filled: false, cls: "text-success-fg" };
    return (
      <Saut valeur={etat.name} className="flex-none leading-none">
        <Icon name={etat.name} filled={etat.filled} className={`text-xl ${etat.cls}`} />
      </Saut>
    );
  };

  const resumeFlight = (f: Flight) => {
    f = complet(f);
    const { fait, total } = progression(f, sens);
    return (
      <>
        {total} article{total > 1 ? "s" : ""}
        {fait > 0 && fait < total && (
          <span className="ml-1.5 font-semibold text-warning-fg">
            {fait}/{total}
          </span>
        )}
      </>
    );
  };

  const actionsFlight = (f: Flight) => {
    const entier = complet(f);
    const termine = flightComplet(entier);
    return (
      <button
        type="button"
        onClick={() => appliquer(deltasFlight(entier, sens, termine))}
        className={`flex-none rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
          termine ? "border-line text-fg-muted hover:text-fg" : "border-accent-fg bg-accent-soft text-accent-fg"
        }`}
      >
        {termine ? "Annuler" : flightVerb(!!f.alloc.equipment_externe, sens)}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      {/* Reste en haut en défilant : la douchette et son résultat, toujours sous les yeux. */}
      <div className="sticky top-0 z-10 -mx-4 bg-bg px-4 py-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            valider();
          }}
          className="relative"
        >
          <Icon
            name="qr_code_scanner"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xl text-fg-muted"
          />
          <input
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            placeholder="Scanner ou chercher (nom, modèle, code)…"
            aria-label="Scanner ou chercher"
            autoComplete="off"
            enterKeyHint="search"
            className="h-11 w-full rounded-xl border border-line-strong bg-surface pl-10 pr-10 text-base focus:border-accent-fg"
          />
          {saisie !== "" && (
            <button
              type="button"
              onClick={() => setSaisie("")}
              aria-label="Effacer la recherche"
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-fg-muted hover:text-fg"
            >
              <Icon name="close" className="text-xl" />
            </button>
          )}
        </form>
        <p role="status" className="mt-2 min-h-5 text-sm">
          {scan && !(fini && scan.ok) ? (
            <span
              className={`flex items-start gap-1.5 ${scan.ok ? "text-success-fg" : "text-danger-fg"}`}
            >
              <Icon name={scan.ok ? "check_circle" : "error"} className="flex-none text-xl" />
              {scan.texte}
            </span>
          ) : fini ? (
            <span className="flex items-center gap-1.5 text-success-fg">
              <Icon name="task_alt" className="coche flex-none text-xl" />
              Tout est pointé.
            </span>
          ) : restantes > 0 ? (
            <span className="text-fg-muted">
              {restantes} unité{restantes > 1 ? "s" : ""} à pointer
            </span>
          ) : null}
        </p>
      </div>

      <FiltresPresta options={options} valeur={filtre} onChange={setFiltre} />

      <ArbrePresta
        noeuds={noeuds}
        ouvertsForces={ouvertsForces}
        complementLigne={complementLigne}
        droiteLigne={droiteLigne}
        eclatLigne={(a) => (retourScan?.ids.includes(a.id) ? retourScan.t : undefined)}
        resumePile={resumePile}
        actionsPile={actionsPile}
        resumeFlight={resumeFlight}
        iconeEtatFlight={iconeEtatFlight}
        actionsFlight={actionsFlight}
      />

      {recherche && noeuds.length === 0 && sansTexte.length > 0 && (
        <p className="py-6 text-center text-sm text-fg-muted">
          Rien ne correspond à « {saisie.trim()} » dans cette prestation.
        </p>
      )}

      {sansTexte.length === 0 && (
        <p className="py-8 text-center text-sm text-fg-muted">Aucun matériel à pointer ici.</p>
      )}
    </div>
  );
}
