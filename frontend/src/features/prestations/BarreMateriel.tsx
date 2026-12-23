import { useState, type ReactNode } from "react";
import { pucesCategories, type FiltreCategorie } from "@/features/catalog/filtreParc";
import type { Categorie } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { Puce, Puces } from "@/shared/Puce";
import { SearchInput } from "@/shared/SearchInput";

/** Recherche et bouton de filtre, au même endroit qu'au Parc. Reste en haut quand la liste
 *  défile. Un filtre posé ne se cache jamais : refermer le retire. */
export function BarreMateriel({
  q,
  onQ,
  onEntree,
  label,
  filtre,
  onEffacer,
  children,
}: {
  q: string;
  onQ: (q: string) => void;
  onEntree?: () => void;
  label: string;
  /** Un filtre est posé. */
  filtre: boolean;
  onEffacer: () => void;
  /** Les rangées de puces. */
  children: ReactNode;
}) {
  const [ouvert, setOuvert] = useState(false);
  const montrer = ouvert || filtre;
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
        <button
          type="button"
          aria-label="Filtrer"
          title="Filtrer"
          aria-expanded={montrer}
          onClick={() => {
            if (filtre) onEffacer();
            setOuvert(!montrer);
          }}
          className={`flex h-11 w-11 flex-none items-center justify-center rounded-xl border transition-colors ${
            montrer
              ? "border-accent-fg bg-accent-soft text-accent-fg"
              : "border-line-strong hover:bg-surface-muted"
          }`}
        >
          <Icon name="filter_list" className="text-2xl" />
        </button>
      </div>
      {montrer && <div className="space-y-1">{children}</div>}
    </>
  );
}

export function PucesCategorie({
  cats,
  ids,
  valeur,
  onChange,
}: {
  cats: Categorie[];
  /** La catégorie de chaque ligne de la liste : seules celles qui servent apparaissent. */
  ids: (number | null)[];
  valeur: FiltreCategorie;
  onChange: (c: FiltreCategorie) => void;
}) {
  const { lignee, choix } = pucesCategories(
    cats,
    ids.map((categorie_id) => ({ categorie_id })),
    valeur,
  );
  if (lignee.length + choix.length === 0) return null;
  return (
    <Puces label="Catégorie">
      {lignee.map((c) => (
        <Puce key={c.id} active retirable onClick={() => onChange(c.parent_id ?? "toutes")}>
          {c.nom}
        </Puce>
      ))}
      {choix.map((c) => (
        <Puce key={c.id} active={false} onClick={() => onChange(c.id)}>
          {c.nom}
        </Puce>
      ))}
      {lignee.length === 0 && ids.includes(null) && (
        <Puce
          active={valeur === "aucune"}
          onClick={() => onChange(valeur === "aucune" ? "toutes" : "aucune")}
        >
          Sans catégorie
        </Puce>
      )}
    </Puces>
  );
}
