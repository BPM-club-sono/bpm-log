import { useEffect, useMemo, useRef, useState } from "react";
import type { Allocation, TypePrestation } from "@/lib/types";
import { normaliser } from "@/lib/barcode";
import { vibrer } from "@/lib/mouvement";
import { Icon } from "@/shared/Icon";
import { Quantite } from "@/shared/Quantite";
import { Saut } from "@/shared/Saut";
import { ArbrePresta, type Flight, type Pile } from "./ArbrePresta";
import { arbrePresta, indexDescendants, progression, type Noeud } from "./arbrePresta";
import { FiltresPresta } from "./FiltresPresta";
import { codeExact, filtrerPresta, optionsFiltre } from "./filtrePresta";
import { deltaPile, deltasFlight, pointables, type Delta, type RetourScan } from "./pointage";
import { current, nomAllocAffiche, target, type ChecklistSens } from "./presta";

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

/** Libellé adapté : matériel loué = réception/rendu, matériel BPM = sortie/retour. */
function actionLabel(externe: boolean, sens: ChecklistSens): string {
  if (sens === "sortie") return externe ? "reçu" : "sorti";
  return externe ? "rendu" : "retourné";
}

/** Verbe du bouton qui pointe une caisse et tout son contenu. */
function flightVerb(externe: boolean, sens: ChecklistSens): string {
  if (sens === "sortie") return externe ? "Tout recevoir" : "Tout sortir";
  return externe ? "Tout rendre" : "Tout rentrer";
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
  // Au retour, ce qui n'est pas sorti n'a rien à faire là (sauf une caisse dont le
  // contenu, lui, est sorti).
  const base = useMemo(() => {
    const lignes = pointables(allocations, prestaType);
    if (sens === "sortie") return lignes;
    const contenu = indexDescendants(lignes);
    return lignes.filter((a) => target(a, sens) > 0 || contenu(a).some((c) => target(c, sens) > 0));
  }, [prestaType, allocations, sens]);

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

  const compte = (fait: number, total: number, externe: boolean) => {
    const complet = total > 0 && fait >= total;
    return (
      <span className={`inline-flex items-center gap-1 ${complet ? "text-success-fg" : ""}`}>
        {complet && <Icon name="check" className="text-base" />}
        <span>
          {fait}/{total} {actionLabel(externe, sens)}
          {total > 1 ? "s" : ""}
        </span>
      </span>
    );
  };

  const complementLigne = (a: Allocation) =>
    compte(current(a, sens), target(a, sens), !!a.equipment_externe);

  const droiteLigne = (a: Allocation) => {
    const val = current(a, sens);
    const tgt = target(a, sens);
    return (
      <Quantite
        valeur={val}
        complet={tgt > 0 && val >= tgt}
        onMoins={val > 0 ? () => onDelta(a, -1) : undefined}
        onPlus={val < tgt ? () => onDelta(a, +1) : undefined}
        // Douze câbles ne se pointent pas un par un.
        onSaisir={
          tgt > 1 ? (n) => onDelta(a, Math.max(0, Math.min(n, tgt)) - val) : undefined
        }
        libelleSaisie={`Nombre pointé de ${nomAllocAffiche(a)}`}
        libelleMoins="Retirer un"
        libellePlus="Pointer un"
      />
    );
  };

  const resumePile = (p: Pile) => {
    const { fait, total } = progression(p, sens);
    return compte(fait, total, !!p.unites[0].equipment_externe);
  };

  const actionsPile = (p: Pile) => {
    const moins = deltaPile(p.unites, sens, -1);
    const plus = deltaPile(p.unites, sens, 1);
    const val = p.unites.reduce((n, u) => n + current(u, sens), 0);
    return (
      <Quantite
        valeur={val}
        complet={plus === null}
        onMoins={moins ? () => appliquer([moins]) : undefined}
        onPlus={plus ? () => appliquer([plus]) : undefined}
        libelleMoins={`Retirer un ${p.nom}`}
        libellePlus={`Pointer un ${p.nom}`}
      />
    );
  };

  /** Complet = tous les articles ET la caisse pointés. */
  const flightComplet = (f: Flight) => {
    f = complet(f);
    const { fait, total } = progression(f, sens);
    return fait === total && current(f.alloc, sens) >= target(f.alloc, sens);
  };

  const resumeFlight = (f: Flight) => {
    f = complet(f);
    const { fait, total } = progression(f, sens);
    const articles = `${total} article${total > 1 ? "s" : ""}`;
    if (flightComplet(f)) {
      return (
        <span className="inline-flex items-center gap-1 text-success-fg">
          <Icon name="check" className="text-base" />
          Caisse et {articles}
        </span>
      );
    }
    // Tout est pointé sauf la caisse elle-même : le dire, sinon on cherche quoi.
    if (total > 0 && fait === total) return "Reste la caisse";
    return fait > 0 ? `Caisse, ${fait} sur ${articles}` : `Caisse, ${articles}`;
  };

  const actionsFlight = (f: Flight) => {
    const entier = complet(f);
    const termine = flightComplet(entier);
    return (
      <button
        type="button"
        onClick={() => appliquer(deltasFlight(entier, sens, termine))}
        className={`appui h-11 w-[132px] flex-none rounded-lg border text-sm font-semibold ${
          termine
            ? "border-line-strong text-fg-muted hover:bg-surface-muted"
            : "border-accent-fg bg-accent-soft text-accent-fg"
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
            placeholder="Scanner ou chercher…"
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
        iconeLigne={(a) => {
          const fait = target(a, sens) > 0 && current(a, sens) >= target(a, sens);
          return (
            <Saut valeur={fait ? "fait" : "a-faire"} className="leading-none">
              <Icon
                name={fait ? "check_circle" : "radio_button_unchecked"}
                className={`text-xl ${fait ? "text-success-fg" : ""}`}
              />
            </Saut>
          );
        }}
        complementLigne={complementLigne}
        droiteLigne={droiteLigne}
        eclatLigne={(a) => (retourScan?.ids.includes(a.id) ? retourScan.t : undefined)}
        resumePile={resumePile}
        actionsPile={actionsPile}
        resumeFlight={resumeFlight}
        actionsFlight={actionsFlight}
      />

      {recherche && noeuds.length === 0 && sansTexte.length > 0 && (
        <p className="py-6 text-center text-sm text-fg-muted">
          Rien ne correspond à « {saisie.trim()} » dans cette prestation.
        </p>
      )}

      {sansTexte.length === 0 && (
        <p className="py-8 text-center text-sm text-fg-muted">
          {sens === "retour" ? "Rien n'est encore sorti." : "Aucun matériel à pointer ici."}
        </p>
      )}
    </div>
  );
}
