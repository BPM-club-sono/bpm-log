import { Fragment, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { Demande } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { useOrdinateur } from "@/lib/useOrdinateur";
import { Button } from "@/shared/Button";
import { CHAMP, Champ } from "@/shared/Champ";
import { Entete } from "@/shared/Entete";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import {
  entete,
  FIN,
  INTRO,
  nature,
  PRECISION_LIBRES,
  texteDemande,
  TITRE_LIBRES,
} from "./demande";

const s = (n: number) => (n > 1 ? "s" : "");

/** La demande de devis à un loueur : une feuille qu'on relit, copie ou imprime. L'app
 *  n'envoie rien et n'enregistre rien. */
export function DemandePage() {
  const params = useParams();
  const id = Number(params.id);
  const fournisseurId = Number(params.fournisseurId);
  const ordinateur = useOrdinateur();
  const enLigne = useEnLigne();
  const [demande, setDemande] = useState<Demande | null>(null);
  const [echec, setEchec] = useState<string | null>(null);
  const retour = { to: `/prestations/${id}/plan`, label: "Plan Vectorworks" };

  useEffect(() => {
    if (!enLigne || !ordinateur) return;
    let perime = false;
    api<Demande>(`/prestations/${id}/plan/demande/${fournisseurId}`)
      .then((d) => {
        if (perime) return;
        setDemande(d);
        setEchec(null);
      })
      .catch((err) => {
        if (!perime) setEchec(err instanceof ApiError ? err.message : SANS_RESEAU);
      });
    return () => {
      perime = true;
    };
  }, [id, fournisseurId, enLigne, ordinateur]);

  // Une fois lue, elle reste : imprimer rétrécit la page sous la largeur d'un ordinateur.
  if (demande) return <Feuille presta={id} demande={demande} retour={retour} />;
  const message = !ordinateur
    ? "Ouvre le plan sur un ordinateur."
    : (echec ?? (!enLigne ? SANS_RESEAU : null));
  return (
    <div className="space-y-3">
      <Entete retour={retour} titre="Demande de devis" />
      {message ? (
        <p role="alert" className="text-sm text-fg-muted">
          {message}
        </p>
      ) : (
        <Squelette />
      )}
    </div>
  );
}

const SANS_RESEAU = "Il faut du réseau pour le plan.";

function Feuille({
  presta,
  demande: d,
  retour,
}: {
  presta: number;
  demande: Demande;
  retour: { to: string; label: string };
}) {
  const { toast } = useToast();
  // Le lieu n'est pas en base : gardé le temps de l'onglet, d'un loueur à l'autre.
  const cleLieu = `lieu-demande:${presta}`;
  const [lieu, setLieu] = useState(() => sessionStorage.getItem(cleLieu) ?? "");
  const [voirTexte, setVoirTexte] = useState(false);
  const texte = texteDemande(d, lieu);
  const vide = d.rubriques.length === 0 && d.libres.length === 0;
  const retirees = d.retirees.length;

  // Le navigateur propose ce titre comme nom du PDF.
  useEffect(() => {
    const avant = document.title;
    document.title = `Demande de devis ${d.fournisseur} - ${d.prestation}`;
    return () => {
      document.title = avant;
    };
  }, [d.fournisseur, d.prestation]);

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(texte);
      toast("Texte copié.", "success");
    } catch {
      setVoirTexte(true);
      toast("Copie refusée par le navigateur : sélectionne le texte ci-dessous.", "error");
    }
  };

  return (
    <div className="space-y-3">
      <Entete
        retour={retour}
        titre={`Demande à ${d.fournisseur}`}
        action={
          !vide && (
            <>
              <Button variant="ghost" onClick={() => window.print()}>
                <Icon name="print" className="text-xl" />
                Imprimer
              </Button>
              <Button onClick={() => void copier()}>
                <Icon name="content_copy" className="text-xl" />
                Copier le texte
              </Button>
            </>
          )
        }
      >
        <p className="break-words text-sm text-fg-muted">
          {d.contact
            ? `À envoyer à : ${d.contact}`
            : "Aucun contact enregistré pour ce fournisseur."}
        </p>
      </Entete>

      {d.a_choisir > 0 && (
        <Alerte>
          Demande incomplète : {d.a_choisir} pièce{s(d.a_choisir)} encore à choisir.{" "}
          <Link
            to={`/prestations/${presta}/plan?voir=choisir`}
            className="font-semibold underline underline-offset-2"
          >
            Revenir choisir
          </Link>
        </Alerte>
      )}
      {d.illisibles > 0 && (
        <Alerte>
          {d.illisibles} écran{s(d.illisibles)} du plan sans dimensions lisibles : à compter à la
          main, absent{s(d.illisibles)} de cette demande.
        </Alerte>
      )}
      {retirees > 0 && (
        <Alerte>
          Retiré{s(retirees)} du catalogue de {d.fournisseur}, donc absent{s(retirees)} de la
          demande : {d.retirees.map((r) => `${r.quantite} × ${r.nom}`).join(" ; ")}.
        </Alerte>
      )}
      {!d.date_debut && !d.date_fin && (
        <Alerte>La prestation n'a pas de dates : le loueur en aura besoin pour chiffrer.</Alerte>
      )}

      {vide ? (
        <p className="text-sm text-fg-muted">Rien à demander à ce fournisseur.</p>
      ) : (
        <>
          <Champ label="Lieu" facultatif>
            <input
              className={CHAMP}
              value={lieu}
              maxLength={200}
              placeholder="Adresse ou salle, ajoutée à la demande sans être enregistrée"
              onChange={(e) => {
                setLieu(e.target.value);
                sessionStorage.setItem(cleLieu, e.target.value);
              }}
            />
          </Champ>
          <Document demande={d} lieu={lieu} />
          <details open={voirTexte} onToggle={(e) => setVoirTexte(e.currentTarget.open)}>
            <summary className="cursor-pointer py-2 text-sm font-medium">
              Voir le texte à copier
            </summary>
            <pre className="whitespace-pre-wrap break-words rounded-xl bg-surface p-4 font-sans text-sm">
              {texte}
            </pre>
          </details>
        </>
      )}
    </div>
  );
}

function Alerte({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-warning-fg">
      {children}
    </p>
  );
}

/** La feuille telle qu'elle s'imprime (voir `.feuille-demande` dans index.css). */
function Document({ demande: d, lieu }: { demande: Demande; lieu: string }) {
  // Sans aucun code publié, la colonne ne ferait qu'étrangler la désignation.
  const codes = d.rubriques.some((r) => r.articles.some((a) => a.code));
  return (
    <article
      aria-label="Demande de devis"
      className="feuille-demande space-y-5 rounded-2xl bg-surface p-8 text-sm shadow-card"
    >
      <header className="space-y-3">
        <h2 className="titre-ecran">Demande de devis de location</h2>
        <p>
          De BPM, pour <span className="font-semibold">{d.fournisseur}</span>
        </p>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-0.5">
          {entete(d, lieu).map(([nom, valeur]) => (
            <Fragment key={nom}>
              <dt className="text-fg-muted">{nom}</dt>
              <dd className="break-words font-medium">{valeur}</dd>
            </Fragment>
          ))}
        </dl>
        <p>{INTRO}</p>
      </header>
      {d.rubriques.map((r) => (
        <Tableau key={r.nom} titre={r.nom} colonnes={["Désignation", codes ? "Code" : null]}>
          {r.articles.map((a, i) => (
            <Ligne key={i} quantite={a.quantite} detail={codes ? a.code : undefined}>
              <span className="font-medium">{a.nom}</span>
              {a.declinaison && `, ${a.declinaison}`}
              {a.url && (
                <a href={a.url} target="_blank" rel="noreferrer" className="lien-fiche">
                  {a.url}
                </a>
              )}
            </Ligne>
          ))}
        </Tableau>
      ))}
      {d.libres.length > 0 && (
        <Tableau
          titre={TITRE_LIBRES}
          precision={PRECISION_LIBRES}
          colonnes={["Nom sur notre plan", "Nature"]}
        >
          {d.libres.map((l) => (
            <Ligne key={`${l.genre} ${l.nom}`} quantite={l.quantite} detail={nature(l.genre)}>
              <span className="font-medium">{l.nom}</span>
            </Ligne>
          ))}
        </Tableau>
      )}
      <p className="break-inside-avoid whitespace-pre-line">{FIN}</p>
    </article>
  );
}

/** Une rubrique par tableau : son nom et ses colonnes se répètent à chaque page. */
function Tableau({
  titre,
  precision,
  colonnes,
  children,
}: {
  titre: string;
  precision?: string;
  colonnes: [string, string | null];
  children: React.ReactNode;
}) {
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <colgroup>
        <col className="w-14" />
        <col />
        {colonnes[1] && <col className="w-44" />}
      </colgroup>
      <thead>
        <tr>
          <th colSpan={colonnes[1] ? 3 : 2} className="pb-1 text-base font-semibold">
            {titre}
            {precision && <span className="block text-sm font-normal">{precision}</span>}
          </th>
        </tr>
        <tr className="border-b border-line-strong text-xs text-fg-muted">
          <th className="py-1 pr-3 text-right font-medium">Qté</th>
          <th className="py-1 pr-3 font-medium">{colonnes[0]}</th>
          {colonnes[1] && <th className="py-1 font-medium">{colonnes[1]}</th>}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Ligne({
  quantite,
  detail,
  children,
}: {
  quantite: number;
  /** `undefined` : le tableau n'a pas cette colonne. */
  detail: string | null | undefined;
  children: React.ReactNode;
}) {
  return (
    <tr className="break-inside-avoid border-b border-line align-top">
      <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">{quantite}</td>
      <td className="break-words py-1.5 pr-3">{children}</td>
      {detail !== undefined && <td className="break-words py-1.5">{detail}</td>}
    </tr>
  );
}
