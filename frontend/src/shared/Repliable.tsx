import { useId, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

interface RepliableProps {
  /** Contenu de l'en-tête cliquable (titre, compteur, badges…). */
  entete: ReactNode;
  /** Actions à côté de l'en-tête : elles ne déclenchent pas le pliage. */
  actions?: ReactNode;
  children: ReactNode;
  /** Mode non contrôlé : état initial (replié par défaut). */
  defautOuvert?: boolean;
  /** Mode contrôlé : l'appelant pilote l'état (ex. forcer l'ouverture). */
  ouvert?: boolean;
  /** Appelé au clic sur l'en-tête avec le nouvel état souhaité. */
  onBasculer?: (ouvert: boolean) => void;
  className?: string;
  /** Classes de la ligne d'en-tête (padding vertical, etc.). */
  enteteClassName?: string;
}

/**
 * Section repliable partagée : replié par défaut, animation de hauteur douce
 * (grid-template-rows 0fr → 1fr). Le contenu n'est monté qu'à la première
 * ouverture, puis reste monté pour que la fermeture s'anime aussi.
 */
export function Repliable({
  entete,
  actions,
  children,
  defautOuvert = false,
  ouvert: ouvertControle,
  onBasculer,
  className = "",
  enteteClassName = "py-2",
}: RepliableProps) {
  const id = useId();
  const [ouvertInterne, setOuvertInterne] = useState(defautOuvert);
  const controle = ouvertControle !== undefined;
  const ouvert = controle ? ouvertControle : ouvertInterne;

  // Monté dès la première ouverture (y compris forcée), jamais démonté ensuite.
  const [dejaOuvert, setDejaOuvert] = useState(ouvert);
  if (ouvert && !dejaOuvert) setDejaOuvert(true);

  function basculer() {
    const prochain = !ouvert;
    if (!controle) setOuvertInterne(prochain);
    onBasculer?.(prochain);
  }

  return (
    <div className={className}>
      <div className={`flex items-center gap-2 ${enteteClassName}`}>
        <button
          type="button"
          onClick={basculer}
          aria-expanded={ouvert}
          aria-controls={id}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Icon
            name="chevron_right"
            className={`flex-none text-xl text-fg-muted transition-transform duration-200 motion-reduce:transition-none ${
              ouvert ? "rotate-90" : ""
            }`}
          />
          <span className="min-w-0 flex-1">{entete}</span>
        </button>
        {actions}
      </div>
      <div
        id={id}
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
          ouvert ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
        // Contenu replié : hors tabulation et hors lecteurs d'écran.
        {...(ouvert ? {} : ({ inert: "" } as object))}
      >
        <div className="min-h-0 overflow-hidden">{dejaOuvert && children}</div>
      </div>
    </div>
  );
}
