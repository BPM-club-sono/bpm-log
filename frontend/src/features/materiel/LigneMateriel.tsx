import {
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { animer } from "@/lib/mouvement";
import { Icon } from "@/shared/Icon";
import { Repliable } from "@/shared/Repliable";

interface LigneMaterielProps {
  titre: string;
  /** Sous le nom : badges puis texte. Jamais à côté du nom, qu'ils tronqueraient. */
  sous?: ReactNode;
  /** Colonne de gauche (20 px) quand la ligne ne se déplie pas. */
  icone?: ReactNode;
  /** Colonne de droite. Même largeur sur toutes les lignes d'une liste. */
  droite?: ReactNode;
  /** Le nom mène à cet écran (sans `contenu`). */
  lien?: string;
  /** Toucher le nom fait ceci (sans `lien` ni `contenu`). */
  onOuvrir?: () => void;
  /** Attributs du bouton de `onOuvrir` : ligne courante, choix radio, focus. */
  bouton?: ButtonHTMLAttributes<HTMLButtonElement> & { [data: `data-${string}`]: string };
  /** Le nom déplie ce contenu ; la colonne de gauche devient un chevron. */
  contenu?: ReactNode;
  ouvert?: boolean;
  onBasculer?: (ouvert: boolean) => void;
  /** Horodatage du scan ou de l'ajout qui vient de toucher la ligne : elle s'éclaire. */
  eclat?: number;
  testid?: string;
}

/**
 * La ligne de matériel, la même dans toutes les listes :
 * icône ou chevron | nom et infos | zone de droite. Toucher la gauche ouvre, seule la
 * droite agit. Objet, lot et caisse partent du même x ; seul un enfant est en retrait.
 */
export function LigneMateriel({
  titre,
  sous,
  icone,
  droite,
  lien,
  onOuvrir,
  bouton,
  contenu,
  ouvert = false,
  onBasculer,
  eclat = 0,
  testid,
}: LigneMaterielProps) {
  const ligne = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    // Un scan ancien (retour d'onglet, dépliage) ne se rejoue pas.
    if (Date.now() - eclat < 500) {
      animer(ligne.current, { backgroundColor: "var(--accent-soft)" }, 800);
    }
  }, [eclat]);

  const texte = (
    <span className="flex min-h-16 min-w-0 flex-1 items-center gap-2 py-2.5 pl-3 pr-2">
      <span className="flex w-5 flex-none justify-center text-fg-muted">
        {contenu ? (
          <Icon
            name="chevron_right"
            className={`tourne text-xl ${ouvert ? "rotate-90" : ""}`}
          />
        ) : (
          icone
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-pretty break-words text-base font-medium leading-5">{titre}</span>
        {sous && (
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm leading-5 text-fg-muted">
            {sous}
          </span>
        )}
      </span>
    </span>
  );
  const zone = droite && <div className="flex flex-none justify-end pr-2">{droite}</div>;

  return (
    <li ref={ligne} data-testid={testid}>
      {contenu ? (
        <Repliable
          ouvert={ouvert}
          onBasculer={onBasculer}
          entete={texte}
          enteteClassName="ligne-materiel"
          actions={zone}
        >
          <div className="border-t border-line pl-6">{contenu}</div>
        </Repliable>
      ) : (
        <div className="ligne-materiel flex items-center">
          {lien ? (
            <Link to={lien} className="flex min-w-0 flex-1 self-stretch">
              {texte}
            </Link>
          ) : onOuvrir ? (
            <button
              type="button"
              onClick={onOuvrir}
              {...bouton}
              className={`flex min-w-0 flex-1 self-stretch text-left ${bouton?.className ?? ""}`}
            >
              {texte}
            </button>
          ) : (
            texte
          )}
          {zone}
        </div>
      )}
    </li>
  );
}
