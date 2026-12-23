import type { ReactNode } from "react";
import { nomAffiche } from "@/lib/nomAffiche";
import { texteEcart } from "@/lib/quantite";
import type { EquipmentListItem } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { StatusBadge } from "@/shared/StatusBadge";
import { BadgeLocation } from "./Badges";
import { LigneMateriel } from "./LigneMateriel";
import { lieuDe } from "./piles";

function resume(e: EquipmentListItem, modele: boolean, lieu: boolean): string {
  const compte = e.quantite ? [e.quantite.unite, texteEcart(e.quantite)] : [e.barcode_uid];
  return [modele && !e.nom.includes(e.modele_nom ?? "") && e.modele_nom, ...compte, lieu && lieuDe(e)]
    .filter(Boolean)
    .join(" · ");
}

/** Une fiche du parc en ligne, la même partout : Parc, modèle, rangement, ajout à une
 *  prestation. « Fonctionnel » n'a pas de badge : l'exception doit sauter aux yeux. */
export function LigneEquipement({
  item: e,
  modele = false,
  lieu = true,
  texte = resume(e, modele, lieu),
  icone = <Icon name={e.est_contenant ? "inventory_2" : "label"} className="text-xl" />,
  droite,
  lien = `/inventaire/${e.id}`,
  onOuvrir,
  testid,
}: {
  item: EquipmentListItem;
  /** Dire son modèle, quand rien autour ne le dit et que son nom ne le contient pas. */
  modele?: boolean;
  /** Dire où elle est rangée. */
  lieu?: boolean;
  /** Remplace le texte sous le nom. */
  texte?: string;
  icone?: ReactNode;
  droite?: ReactNode;
  /** La fiche, sauf avis contraire ; null = le nom ne mène nulle part. */
  lien?: string | null;
  onOuvrir?: () => void;
  testid?: string;
}) {
  return (
    <LigneMateriel
      testid={testid}
      titre={nomAffiche(e)}
      icone={icone}
      lien={lien ?? undefined}
      onOuvrir={onOuvrir}
      droite={droite}
      sous={
        <>
          {e.statut_actuel !== "Fonctionnel" && <StatusBadge statut={e.statut_actuel} />}
          {e.externe && <BadgeLocation code={e.fournisseur_code} />}
          {e.quantite?.stock_bas && (
            <span className="font-medium text-warning-fg">Stock bas</span>
          )}
          {texte && <span className="min-w-0 break-words">{texte}</span>}
        </>
      }
    />
  );
}
