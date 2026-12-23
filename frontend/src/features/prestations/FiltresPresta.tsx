import { optionsFournisseur, TOUS } from "@/features/materiel/filtreFournisseur";
import type { Allocation } from "@/lib/types";
import { Puce, Puces } from "@/shared/Puce";
import { fourniPar } from "./filtrePresta";

/** Fournisseur en un toucher, pour pointer camion par camion. Masqué s'il n'y en a qu'un. */
export function FiltresPresta({
  allocs,
  valeur,
  onChange,
}: {
  allocs: Allocation[];
  valeur: string;
  onChange: (valeur: string) => void;
}) {
  const options = optionsFournisseur(allocs.map(fourniPar));
  if (options.length < 2) return null;
  return (
    <Puces label="Fournisseur">
      {[{ value: TOUS, label: "Tous" }, ...options].map((o) => (
        <Puce key={o.value} active={valeur === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </Puce>
      ))}
    </Puces>
  );
}
