import type { ReactNode } from "react";
import { Retour } from "./Retour";

/** Haut d'un écran profond : lien vers le parent, puis titre, puis infos. L'action se pose
 *  toujours sur la ligne du titre : même endroit d'un écran à l'autre. */
export function Entete({
  retour,
  titre,
  action,
  children,
}: {
  retour: { to: string; label: string };
  titre: ReactNode;
  action?: ReactNode;
  /** Sous le titre : état, dates, référence… */
  children?: ReactNode;
}) {
  return (
    <header>
      <Retour {...retour} />
      <div className="mt-2 flex items-start justify-between gap-3">
        <h1 className="titre-ecran min-w-0 flex-1 text-balance break-words py-1.5">{titre}</h1>
        {action && <div className="flex flex-none items-center gap-2">{action}</div>}
      </div>
      {children && <div className="mt-1">{children}</div>}
    </header>
  );
}
