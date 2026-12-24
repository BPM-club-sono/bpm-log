import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ArticleResume } from "@/lib/types";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { Badge } from "@/shared/Badge";
import { SearchInput } from "@/shared/SearchInput";
import { Squelette } from "@/shared/Squelette";

/** Recherche dans les catalogues en ligne : la même sur la page catalogue et pour lier. */
export function RechercheArticles({
  fournisseurId,
  version,
  onChoisir,
  autoFocus,
}: {
  autoFocus?: boolean;
  fournisseurId?: number;
  /** Change quand le catalogue a été mis à jour : la liste se relit. */
  version?: string | null;
  onChoisir: (article: ArticleResume) => void;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState<{ total: number; articles: ArticleResume[] } | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    let actif = true;
    const attente = setTimeout(() => {
      const params = new URLSearchParams({ q });
      if (fournisseurId) params.set("fournisseur_id", String(fournisseurId));
      api<{ total: number; articles: ArticleResume[] }>(`/catalogue/articles?${params}`).then(
        (p) => {
          if (!actif) return;
          setPage(p);
          setErreur(false);
        },
        () => actif && setErreur(true),
      );
    }, 200);
    return () => {
      actif = false;
      clearTimeout(attente);
    };
  }, [q, fournisseurId, version]);

  return (
    <div className="space-y-3">
      <SearchInput
        value={q}
        onChange={setQ}
        placeholder="Nom, marque, code ou rubrique…"
        aria-label="Rechercher un produit"
        autoFocus={autoFocus}
      />
      {erreur && <p className="text-sm text-danger-fg">Recherche indisponible.</p>}
      {!erreur && !page && <Squelette lignes={3} />}
      {!erreur && page && page.articles.length === 0 && (
        <p className="py-4 text-sm text-fg-muted">Aucun produit trouvé.</p>
      )}
      {!erreur && page && page.articles.length > 0 && (
        <>
          <ul className="liste">
            {page.articles.map((a) => (
              <LigneMateriel
                key={a.id}
                titre={a.nom}
                onOuvrir={() => onChoisir(a)}
                sous={
                  <>
                    {a.retire_le && <Badge ton="neutre" label="Retiré du site" />}
                    <span>{[a.marque, a.sous_titre].filter(Boolean).join(" · ")}</span>
                  </>
                }
              />
            ))}
          </ul>
          {page.total > page.articles.length && (
            <p className="text-sm text-fg-muted">
              {page.articles.length} affichés sur {page.total} : précise la recherche.
            </p>
          )}
        </>
      )}
    </div>
  );
}
