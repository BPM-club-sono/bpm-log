import type { Declinaison } from "@/lib/types";
import { Champ, CHAMP } from "@/shared/Champ";

/** Quelle pièce de la fiche : rien à montrer si elle n'en couvre qu'une. */
export function ChoixDeclinaison({
  declinaisons,
  valeur,
  onChange,
}: {
  declinaisons: Declinaison[];
  valeur: number | "";
  onChange: (id: number | "") => void;
}) {
  const actives = declinaisons.filter((d) => !d.retire_le);
  if (actives.length === 0) return null;
  return (
    <Champ label="Déclinaison">
      <select
        value={valeur}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        className={CHAMP}
      >
        <option value="">Toute la fiche</option>
        {actives.map((d) => (
          <option key={d.id} value={d.id}>
            {d.libelle} ({d.code})
          </option>
        ))}
      </select>
    </Champ>
  );
}
