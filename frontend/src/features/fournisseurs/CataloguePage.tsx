import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { EtatCatalogue, Fournisseur } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Button } from "@/shared/Button";
import { Entete } from "@/shared/Entete";
import { Feuille } from "@/shared/Feuille";
import { Icon } from "@/shared/Icon";
import { useToast } from "@/shared/Toast";
import { ArticleFiche } from "./ArticleFiche";
import { RechercheArticles } from "./RechercheArticles";

const date = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Catalogue en ligne d'un fournisseur : état de sa recopie et recherche. */
export function CataloguePage() {
  const fournisseurId = Number(useParams<{ id: string }>().id);
  const { user } = useAuth();
  const { toast } = useToast();
  const [nom, setNom] = useState("");
  const [etat, setEtat] = useState<EtatCatalogue | null>(null);
  const [erreur, setErreur] = useState(false);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [lancement, setLancement] = useState(false);

  const lireEtat = useCallback(async () => {
    try {
      setEtat(await api<EtatCatalogue>(`/fournisseurs/${fournisseurId}/catalogue`));
      setErreur(false);
    } catch {
      setErreur(true);
    }
  }, [fournisseurId]);

  useEffect(() => {
    void lireEtat();
    api<Fournisseur[]>("/fournisseurs").then(
      (liste) => setNom(liste.find((f) => f.id === fournisseurId)?.nom ?? ""),
      () => {},
    );
  }, [lireEtat, fournisseurId]);

  const enCours = etat?.en_cours ?? false;
  useEffect(() => {
    if (!enCours) return;
    const suivi = setInterval(() => void lireEtat(), 2000);
    return () => clearInterval(suivi);
  }, [enCours, lireEtat]);

  async function mettreAJour() {
    setLancement(true);
    try {
      await api(`/fournisseurs/${fournisseurId}/catalogue/maj`, { method: "POST" });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Lancement impossible.", "error");
    }
    await lireEtat();
    setLancement(false);
  }

  return (
    <div className="space-y-5">
      <Entete retour={{ to: "/fournisseurs", label: "Fournisseurs" }} titre={`Catalogue ${nom}`} />

      {erreur && <p className="text-sm text-danger-fg">Catalogue indisponible.</p>}
      {etat && (
        <section className="space-y-2 text-sm" data-testid="etat-catalogue">
          <p className="text-fg-muted">
            {etat.nb_articles} produit{etat.nb_articles > 1 ? "s" : ""} ·{" "}
            {etat.dernier_succes ? `à jour le ${date(etat.dernier_succes)}` : "jamais mis à jour"}
          </p>
          {etat.en_cours && (
            <p role="status">
              Mise à jour en cours : {etat.nb_lus} fiche{etat.nb_lus > 1 ? "s" : ""} sur{" "}
              {etat.nb_a_lire}.
            </p>
          )}
          {!etat.en_cours && etat.erreur && <p className="text-danger-fg">{etat.erreur}</p>}
          {!etat.sync_active && (
            <p className="text-fg-muted">
              Mise à jour éteinte : elle attend l'accord écrit du fournisseur (réglage
              CATALOGUE_SYNC).
            </p>
          )}
          {user?.role === "Admin" && etat.catalogue && (
            <Button
              variant="ghost"
              disabled={!etat.sync_active || etat.en_cours}
              loading={lancement}
              onClick={() => void mettreAJour()}
            >
              <Icon name="refresh" className="text-xl" />
              Mettre à jour
            </Button>
          )}
        </section>
      )}

      <RechercheArticles
        fournisseurId={fournisseurId}
        version={etat?.dernier_succes}
        onChoisir={(a) => setChoisi(a.id)}
      />

      <Feuille ouverte={choisi !== null} titre="Produit" onFermer={() => setChoisi(null)}>
        {choisi !== null && <ArticleFiche key={choisi} articleId={choisi} />}
      </Feuille>
    </div>
  );
}
