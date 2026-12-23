import { Puce, Puces } from "@/shared/Puce";
import type { OptionFiltre } from "./filtrePresta";

/**
 * Chips de filtre par loueur. Masquées s'il y a moins de 2 groupes réels
 * (« Tous » + au moins deux autres options).
 */
export function FiltresPresta({
  options,
  valeur,
  onChange,
}: {
  options: OptionFiltre[];
  valeur: string;
  onChange: (valeur: string) => void;
}) {
  if (options.length <= 2) return null;
  return (
    <Puces label="Provenance">
      {options.map((o) => (
        <Puce key={o.valeur} active={valeur === o.valeur} onClick={() => onChange(o.valeur)}>
          {o.libelle}
        </Puce>
      ))}
    </Puces>
  );
}
