import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Allocation } from "@/lib/types";
import { estHs, nomAlloc, STATUT_BLOQUANT } from "./presta";

/** Badge « Location » (+ nom du loueur quand on le connaît). */
export function BadgeLocation({ loueur }: { loueur?: string | null }) {
  return (
    <span className="flex-none rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
      Location{loueur ? ` · ${loueur}` : ""}
    </span>
  );
}

/** Badges d'une allocation : HS/Perdu/Réformé si l'unité est tombée, Location si louée. */
export function BadgesAlloc({ alloc }: { alloc: Allocation }) {
  return (
    <>
      {estHs(alloc) && (
        <span className="flex-none rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-danger">
          {STATUT_BLOQUANT[alloc.equipment_statut!]}
        </span>
      )}
      {alloc.equipment_externe && <BadgeLocation />}
    </>
  );
}

/**
 * Ligne d'allocation partagée par tous les écrans d'une prestation : nom,
 * badges, complément sous le nom, zone libre à droite (supprimer, +/−…).
 */
export function LigneAlloc({
  alloc,
  complement,
  droite,
  lien,
}: {
  alloc: Allocation;
  complement?: ReactNode;
  droite?: ReactNode;
  /** Rend toute la ligne cliquable (ex. vers la fiche équipement). */
  lien?: string;
}) {
  const contenu = (
    <>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <span className="truncate">{nomAlloc(alloc)}</span>
          <BadgesAlloc alloc={alloc} />
        </p>
        {complement}
      </div>
      {droite}
    </>
  );
  const classe = "flex items-center justify-between gap-3 py-3";
  return (
    <li data-testid={`ligne-${nomAlloc(alloc)}`} className={lien ? undefined : classe}>
      {lien ? (
        <Link to={lien} className={classe}>
          {contenu}
        </Link>
      ) : (
        contenu
      )}
    </li>
  );
}
