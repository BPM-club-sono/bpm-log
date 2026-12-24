import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { Modele } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Champ, CHAMP } from "@/shared/Champ";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ChoixDeclinaison } from "./ChoixDeclinaison";
import { lienSur } from "./lienSur";
import { useArticle } from "./useArticle";

const nombre = (n: number) => n.toLocaleString("fr-FR");

/** Détail d'un produit du catalogue : ses infos, son site, et le modèle qu'on en tire. */
export function ArticleFiche({ articleId }: { articleId: number }) {
  const { article, erreur } = useArticle(articleId);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [declinaisonId, setDeclinaisonId] = useState<number | "">("");
  // null : le nom proposé, qui suit la déclinaison choisie.
  const [nomSaisi, setNomSaisi] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  if (erreur) return <p className="text-sm text-danger-fg">Produit indisponible.</p>;
  if (!article) return <Squelette lignes={4} />;

  const declinaison = article.declinaisons.find((d) => d.id === declinaisonId);
  const nom = nomSaisi ?? [article.nom, declinaison?.libelle].filter(Boolean).join(" ").slice(0, 120);
  const url = lienSur(article.url);
  const cotes =
    article.longueur && article.largeur && article.hauteur
      ? `${[article.longueur, article.largeur, article.hauteur].map(nombre).join(" × ")} cm`
      : null;

  async function creer() {
    setEnvoi(true);
    setRefus(null);
    try {
      const modele = await api<Modele>(`/catalogue/articles/${articleId}/modele`, {
        method: "POST",
        body: { nom: nom.trim() || null, declinaison_id: declinaison?.id ?? null },
      });
      toast("Modèle créé.", "success");
      navigate(`/modeles/${modele.id}`);
    } catch (e) {
      setRefus(e instanceof ApiError ? e.message : "Création impossible.");
      setEnvoi(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-sm text-fg-muted">
        <p>{[article.marque, article.sous_titre].filter(Boolean).join(" · ")}</p>
        {article.rubrique && <p>{article.rubrique}</p>}
        {(article.poids || cotes) && (
          <p>{[article.poids && `${nombre(article.poids)} kg`, cotes].filter(Boolean).join(" · ")}</p>
        )}
      </div>
      {article.description && (
        <p className="whitespace-pre-line break-words text-sm">{article.description}</p>
      )}
      {article.infos && (
        <p className="whitespace-pre-line break-words text-sm text-fg-muted">{article.infos}</p>
      )}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="appui inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong text-sm font-semibold hover:bg-surface-muted"
        >
          <Icon name="open_in_new" className="text-xl" />
          Voir chez {article.fournisseur_nom}
        </a>
      )}

      {article.modeles.length > 0 && (
        <div className="space-y-1">
          <h3 className="titre-section">Modèles liés</h3>
          <ul>
            {article.modeles.map((m) => (
              <li key={m.modele_id}>
                <Link
                  to={`/modeles/${m.modele_id}`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-accent-fg"
                >
                  {m.modele_nom}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3 border-t border-line pt-4">
        <ChoixDeclinaison
          declinaisons={article.declinaisons}
          valeur={declinaisonId}
          onChange={setDeclinaisonId}
        />
        <Champ label="Nom du modèle">
          <input value={nom} onChange={(e) => setNomSaisi(e.target.value)} className={CHAMP} />
        </Champ>
        {refus && <p className="text-sm text-danger-fg">{refus}</p>}
        <Button className="w-full" loading={envoi} onClick={() => void creer()}>
          <Icon name="add" className="text-xl" />
          Créer le modèle
        </Button>
      </div>
    </div>
  );
}
