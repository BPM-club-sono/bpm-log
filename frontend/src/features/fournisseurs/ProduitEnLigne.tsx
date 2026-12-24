import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { ReferenceFournisseur } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { useAuth } from "@/app/AuthContext";
import { Button } from "@/shared/Button";
import { Feuille } from "@/shared/Feuille";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ChoixDeclinaison } from "./ChoixDeclinaison";
import { lienSur } from "./lienSur";
import { RechercheArticles } from "./RechercheArticles";
import { useArticle } from "./useArticle";

/** Sur la fiche d'un équipement : la fiche en ligne de son modèle, ou de quoi la lier.
 *  Sans réponse (hors ligne, jamais vue), rien ne s'affiche. */
export function ProduitEnLigne({ modeleId }: { modeleId: number }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const enLigne = useEnLigne();
  const peutLier = (user?.role === "Admin" || user?.role === "Staff") && enLigne;
  const [refs, setRefs] = useState<ReferenceFournisseur[] | null>(null);
  const [liaison, setLiaison] = useState(false);
  const [articleId, setArticleId] = useState<number | null>(null);

  const lire = useCallback(async () => {
    try {
      setRefs(await api<ReferenceFournisseur[]>(`/modeles/${modeleId}/references`));
    } catch {
      setRefs(null);
    }
  }, [modeleId]);

  useEffect(() => {
    void lire();
  }, [lire]);

  async function delier(ref: ReferenceFournisseur) {
    if (!window.confirm(`Délier ce modèle de « ${ref.article_nom} » ?`)) return;
    try {
      await api(`/modeles/${modeleId}/references/${ref.fournisseur_id}`, { method: "DELETE" });
      await lire();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Impossible de délier.", "error");
    }
  }

  function fermer() {
    setLiaison(false);
    setArticleId(null);
  }

  if (!refs || (refs.length === 0 && !peutLier)) return null;

  return (
    <>
      <ul className="liste">
        {refs.map((ref) => (
          <li key={ref.fournisseur_id} className="flex items-center">
            <a
              href={lienSur(ref.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="ligne min-w-0 flex-1"
            >
              <Icon name="open_in_new" className="text-xl text-fg-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">Voir chez {ref.fournisseur_nom}</span>
                <span className="block truncate text-sm text-fg-muted">
                  {[ref.article_nom, ref.declinaison_libelle, ref.retire_le && "retiré du site"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </a>
            {peutLier && (
              <button
                type="button"
                onClick={() => void delier(ref)}
                aria-label={`Délier de ${ref.fournisseur_nom}`}
                title="Délier"
                className="mr-2 flex h-11 w-11 flex-none items-center justify-center rounded-lg text-fg-muted hover:bg-surface-muted"
              >
                <Icon name="close" className="text-xl" />
              </button>
            )}
          </li>
        ))}
        {refs.length === 0 && (
          <li>
            <button type="button" onClick={() => setLiaison(true)} className="ligne">
              <Icon name="search" className="text-xl text-fg-muted" />
              <span className="min-w-0 flex-1 font-medium">Lier à un produit</span>
              <Icon name="chevron_right" className="text-xl text-fg-muted" />
            </button>
          </li>
        )}
      </ul>

      <Feuille ouverte={liaison} titre="Lier à un produit" onFermer={fermer} hauteurFixe>
        {articleId === null ? (
          <RechercheArticles onChoisir={(a) => setArticleId(a.id)} />
        ) : (
          <Confirmation
            key={articleId}
            modeleId={modeleId}
            articleId={articleId}
            onRetour={() => setArticleId(null)}
            onLie={async () => {
              fermer();
              await lire();
            }}
          />
        )}
      </Feuille>
    </>
  );
}

function Confirmation({
  modeleId,
  articleId,
  onRetour,
  onLie,
}: {
  modeleId: number;
  articleId: number;
  onRetour: () => void;
  onLie: () => Promise<void>;
}) {
  const { article, erreur } = useArticle(articleId);
  const { toast } = useToast();
  const [declinaisonId, setDeclinaisonId] = useState<number | "">("");
  const [envoi, setEnvoi] = useState(false);

  async function lier() {
    setEnvoi(true);
    try {
      await api(`/modeles/${modeleId}/references`, {
        method: "PUT",
        body: { article_id: articleId, declinaison_id: declinaisonId || null },
      });
      await onLie();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Liaison impossible.", "error");
      setEnvoi(false);
    }
  }

  if (erreur) return <p className="text-sm text-danger-fg">Produit indisponible.</p>;
  if (!article) return <Squelette lignes={3} />;
  return (
    <div className="space-y-4">
      <p className="font-medium">{article.nom}</p>
      <p className="text-sm text-fg-muted">
        {[article.fournisseur_nom, article.marque, article.sous_titre].filter(Boolean).join(" · ")}
      </p>
      <ChoixDeclinaison
        declinaisons={article.declinaisons}
        valeur={declinaisonId}
        onChange={setDeclinaisonId}
      />
      <Button className="w-full" loading={envoi} onClick={() => void lier()}>
        Lier
      </Button>
      <Button variant="ghost" className="w-full" onClick={onRetour}>
        Choisir un autre produit
      </Button>
    </div>
  );
}
