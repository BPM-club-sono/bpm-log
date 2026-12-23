import { nomAffiche } from "@/lib/nomAffiche";
import type { EquipmentListItem } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { NombreSeul } from "@/shared/Quantite";
import { BadgeHs, BadgeLocation } from "./Badges";
import { LigneEquipement } from "./LigneEquipement";
import { LigneMateriel } from "./LigneMateriel";
import { cleModele, empiler, lieuDe } from "./piles";
import { STATUT_BLOQUANT } from "./statuts";
import { useOuverts } from "./useOuverts";

/** Un flight ou un matériel compté ne s'empile pas : chacun est une ligne. */
const cleDe = (e: EquipmentListItem) =>
  e.modele_id == null || e.est_contenant || e.quantite
    ? null
    : cleModele({ modele_id: e.modele_id, fournisseur_id: e.fournisseur_id ?? null });

/** Une unité seule se range au nom de son modèle, comme la pile qu'elle devient à deux. */
const nomDe = (e: EquipmentListItem) =>
  cleDe(e) === null ? nomAffiche(e) : (e.modele_nom_court ?? e.modele_nom ?? nomAffiche(e));

const comparer = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

/** Des fiches du parc, empilées par modèle et par loueur : la pile dit combien, et se déplie
 *  sur ses unités. À droite, toujours le nombre. */
export function ListeFiches({
  items,
  lieu = true,
  onOuvrirFlight,
}: {
  items: EquipmentListItem[];
  /** Dire où c'est rangé. Inutile quand la liste est ce rangement. */
  lieu?: boolean;
  /** Toucher un flight fait ceci, au lieu d'ouvrir sa fiche. */
  onOuvrirFlight?: (e: EquipmentListItem) => void;
}) {
  const { ouverts, basculer } = useOuverts();
  const tries = [...items].sort(
    (a, b) => comparer(nomDe(a), nomDe(b)) || comparer(nomAffiche(a), nomAffiche(b)),
  );
  return (
    <ul className="liste">
      {empiler(tries, cleDe).map(({ cle, items: unites }) => {
        const e = unites[0];
        if (e.est_contenant && onOuvrirFlight) {
          return (
            <LigneEquipement
              key={e.id}
              item={e}
              lieu={lieu}
              lien={null}
              onOuvrir={() => onOuvrirFlight(e)}
              droite={<Icon name="chevron_right" className="pr-3 text-xl text-fg-muted" />}
            />
          );
        }
        if (cle === null || unites.length === 1) {
          return (
            <LigneEquipement
              key={e.id}
              item={e}
              modele
              lieu={lieu}
              droite={<NombreSeul valeur={e.quantite?.actuelle ?? 1} />}
            />
          );
        }
        const hs = unites.filter((u) => STATUT_BLOQUANT[u.statut_actuel]).length;
        const lieux = [...new Set(unites.map(lieuDe))];
        const ou = lieux.length > 1 ? `${lieux.length} rangements` : lieux[0];
        return (
          <LigneMateriel
            key={cle}
            testid={`pile-${e.modele_nom}`}
            titre={nomDe(e)}
            sous={
              (hs > 0 || e.externe || (lieu && ou)) && (
                <>
                  {hs > 0 && <BadgeHs label={`${hs} HS`} />}
                  {e.externe && <BadgeLocation code={e.fournisseur_code} />}
                  {lieu && ou && <span>{ou}</span>}
                </>
              )
            }
            droite={<NombreSeul valeur={unites.length} />}
            ouvert={ouverts[cle] ?? false}
            onBasculer={(o) => basculer(cle, o)}
            contenu={
              <ul className="divide-y divide-line">
                {unites.map((u) => (
                  <LigneEquipement key={u.id} item={u} lieu={lieu} />
                ))}
              </ul>
            }
          />
        );
      })}
    </ul>
  );
}
