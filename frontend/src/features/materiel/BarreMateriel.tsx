import { BoutonFiltres, FiltresActifs, type FiltreActif } from "@/shared/Filtres";
import { SearchInput } from "@/shared/SearchInput";

/** Recherche et bouton de filtre, au même endroit dans toutes les listes de matériel. Reste en haut quand la liste
 *  défile ; les filtres actifs, dessous, se retirent d'un toucher. */
export function BarreMateriel({
  q,
  onQ,
  onEntree,
  label,
  actifs,
  onFiltrer,
}: {
  q: string;
  onQ: (q: string) => void;
  onEntree?: () => void;
  label: string;
  actifs: FiltreActif[];
  onFiltrer: () => void;
}) {
  // Sans conteneur : la barre ne colle en haut que dans la hauteur de son parent.
  return (
    <>
      <div className="sticky top-0 z-10 -mx-4 flex gap-2 bg-bg px-4 py-2">
        <SearchInput
          value={q}
          onChange={onQ}
          placeholder="Modèle, nom ou code…"
          aria-label={label}
          autoComplete="off"
          enterKeyHint="search"
          className="min-w-0 flex-1"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            onEntree?.();
          }}
        />
        <BoutonFiltres nb={actifs.length} onClick={onFiltrer} />
      </div>
      <FiltresActifs actifs={actifs} />
    </>
  );
}
