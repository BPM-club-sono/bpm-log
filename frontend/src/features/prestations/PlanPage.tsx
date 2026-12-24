import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { ModeleField } from "@/features/equipment/ModeleField";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { useCategories } from "@/features/materiel/useCategories";
import { api, ApiError } from "@/lib/api";
import type { EcartPlan, LignePlan, Modele, PlanMvr, PrestationDetail } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { useOrdinateur } from "@/lib/useOrdinateur";
import { Badge } from "@/shared/Badge";
import { Button } from "@/shared/Button";
import { Entete } from "@/shared/Entete";
import { Feuille } from "@/shared/Feuille";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { bilanPlan, etatsLigne, grouperPlan, iconeLigne, resumeEcart } from "./planMvr";
import { usePrestation } from "./usePrestation";

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Il faut du réseau pour le plan.";

/** Plan Vectorworks d'une prestation : ce que le Parc couvre, ce qui manque. Réservé aux
 *  ordinateurs : ailleurs, rien du plan n'est chargé. */
export function PlanPage() {
  const id = Number(useParams().id);
  const ordinateur = useOrdinateur();
  const { detail, loading, error } = usePrestation(id);

  if (loading && !detail) return <Squelette fiche />;
  return (
    <div className="space-y-5">
      <Entete
        retour={{ to: `/prestations/${id}`, label: detail?.nom ?? "Prestation" }}
        titre="Plan Vectorworks"
      />
      {!ordinateur ? (
        <p className="text-sm text-fg-muted">Ouvre le plan sur un ordinateur.</p>
      ) : detail ? (
        <Plan key={id} detail={detail} />
      ) : (
        <p className="text-sm text-danger-fg">{error}</p>
      )}
    </div>
  );
}

function Plan({ detail }: { detail: PrestationDetail }) {
  const id = detail.id;
  const { user } = useAuth();
  const { toast } = useToast();
  const enLigne = useEnLigne();
  // `undefined` : pas encore lu. `null` : la prestation n'a pas de plan.
  const [plan, setPlan] = useState<PlanMvr | null | undefined>(undefined);
  const [echec, setEchec] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [ajout, setAjout] = useState(false);
  const [choix, setChoix] = useState<LignePlan | null>(null);

  useEffect(() => {
    if (!enLigne) return;
    let perime = false;
    api<PlanMvr | null>(`/prestations/${id}/plan`)
      .then((p) => {
        if (perime) return;
        setPlan(p);
        setEchec(null);
      })
      .catch((err) => !perime && setEchec(message(err)));
    return () => {
      perime = true;
    };
  }, [id, enLigne]);

  const deposer = useCallback(
    async (fichier: File) => {
      setEnvoi(true);
      setEchec(null);
      try {
        const corps = new FormData();
        corps.append("fichier", fichier);
        setPlan(await api<PlanMvr>(`/prestations/${id}/plan`, { method: "PUT", body: corps }));
      } catch (err) {
        setEchec(message(err));
      } finally {
        setEnvoi(false);
      }
    },
    [id],
  );

  const ajouter = async () => {
    setAjout(true);
    try {
      const r = await api<{ ajoutes: number; plan: PlanMvr }>(`/prestations/${id}/plan/ajout`, {
        method: "POST",
      });
      setPlan(r.plan);
      toast(
        r.ajoutes === 0
          ? "Rien à ajouter : quelqu'un d'autre a pris ce matériel."
          : `${r.ajoutes} objet${r.ajoutes > 1 ? "s ajoutés" : " ajouté"} à la prestation.`,
        r.ajoutes === 0 ? "info" : "success",
      );
    } catch (err) {
      toast(message(err), "error");
    } finally {
      setAjout(false);
    }
  };

  const retirer = async () => {
    if (!window.confirm("Retirer ce plan ? Le matériel déjà ajouté reste dans la prestation.")) {
      return;
    }
    try {
      await api(`/prestations/${id}/plan`, { method: "DELETE" });
      setPlan(null);
    } catch (err) {
      toast(message(err), "error");
    }
  };

  const gere = (user?.role === "Admin" || user?.role === "Staff") && enLigne;
  const terminee = detail.statut === "Terminee";
  const alerte = (echec ?? (!enLigne && "Il faut du réseau pour le plan.")) || null;

  return (
    <>
      {alerte && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger-fg">
          {alerte}
        </p>
      )}
      {plan === undefined && !alerte && <Squelette />}
      {plan === null &&
        (gere ? (
          <Depot envoi={envoi} onFichier={deposer} />
        ) : (
          <p className="text-sm text-fg-muted">Cette prestation n'a pas de plan.</p>
        ))}
      {plan && (
        <div className="grid grid-cols-[20rem_minmax(0,1fr)] items-start gap-8">
          <div className="sticky top-0 space-y-5">
            <Bilan plan={plan}>
              {gere && !terminee && (
                <Ajouter plan={plan} loading={ajout} onAjouter={() => void ajouter()} />
              )}
              {gere && terminee && (
                <p className="text-sm text-fg-muted">
                  Prestation clôturée : rouvre-la pour ajouter du matériel.
                </p>
              )}
            </Bilan>
            <Ecarts ecarts={plan.ecarts} />
            <Fichier
              plan={plan}
              envoi={envoi}
              onFichier={gere ? deposer : undefined}
              onRetirer={gere ? () => void retirer() : undefined}
            />
          </div>
          <Lignes plan={plan} onChoisir={gere ? setChoix : undefined} />
        </div>
      )}
      <Association
        prestaId={id}
        ligne={choix}
        onFermer={() => setChoix(null)}
        onChange={(p) => {
          setPlan(p);
          setChoix(null);
        }}
      />
    </>
  );
}

/** Champ de fichier en grand, qui accepte aussi un glisser-déposer. */
function ZoneFichier({
  envoi,
  onFichier,
  className,
  children,
}: {
  envoi: boolean;
  onFichier: (f: File) => Promise<void>;
  className: string;
  children: ReactNode;
}) {
  const [survol, setSurvol] = useState(false);
  const surDepot = (e: DragEvent) => {
    e.preventDefault();
    setSurvol(false);
    const fichier = e.dataTransfer.files[0];
    if (fichier && !envoi) void onFichier(fichier);
  };
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setSurvol(true);
      }}
      onDragLeave={() => setSurvol(false)}
      onDrop={surDepot}
      aria-busy={envoi || undefined}
      className={`flex cursor-pointer items-center justify-center rounded-xl border focus-within:border-accent-fg ${
        survol ? "border-accent-fg bg-accent-soft" : "border-line-strong hover:bg-surface-muted"
      } ${className}`}
    >
      <input
        type="file"
        accept=".mvr,.zip"
        className="sr-only"
        disabled={envoi}
        onChange={(e) => {
          const fichier = e.target.files?.[0];
          // Remis à vide : redéposer le même fichier doit déclencher un envoi.
          e.target.value = "";
          if (fichier) void onFichier(fichier);
        }}
      />
      {children}
    </label>
  );
}

function Depot({ envoi, onFichier }: { envoi: boolean; onFichier: (f: File) => Promise<void> }) {
  return (
    <div className="max-w-2xl space-y-3">
      <ZoneFichier
        envoi={envoi}
        onFichier={onFichier}
        className="min-h-48 flex-col gap-2 border-dashed p-6 text-center"
      >
        <Icon name="account_tree" className="text-4xl text-fg-muted" />
        <span className="font-medium">{envoi ? "Lecture du plan…" : "Déposer un plan MVR"}</span>
        <span className="text-sm text-fg-muted">Fichier .mvr ou .mvr.zip, 20 Mo au plus</span>
      </ZoneFichier>
      <p className="text-sm text-fg-muted">
        Dans Vectorworks : Fichier, Exporter, Exporter MVR, avec les données et la géométrie.
      </p>
    </div>
  );
}

function Bilan({ plan, children }: { plan: PlanMvr; children: ReactNode }) {
  const b = bilanPlan(plan.lignes);
  const rangees: [string, number][] = [
    ["Prévu au plan", b.prevu],
    ["Déjà dans la prestation", b.deja],
    ["Disponible chez BPM", b.aAjouter],
    ["Manquant", b.manquant],
    ["À associer", b.aAssocier],
  ];
  return (
    <section className="space-y-3" aria-label="Bilan du plan">
      <dl className="liste">
        {rangees.map(([label, n]) => (
          <div key={label} className="flex items-center justify-between px-3 py-2.5 text-sm">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="text-base font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {children}
      {!plan.presta_datee && (
        <p className="text-sm text-fg-muted">
          Sans date, « disponible » ne tient pas compte des autres prestations.
        </p>
      )}
    </section>
  );
}

function Ajouter({
  plan,
  loading,
  onAjouter,
}: {
  plan: PlanMvr;
  loading: boolean;
  onAjouter: () => void;
}) {
  const n = bilanPlan(plan.lignes).aAjouter;
  return (
    <Button className="w-full" onClick={onAjouter} disabled={n === 0} loading={loading}>
      {n === 0 ? "Rien à ajouter" : `Ajouter ${n} objet${n > 1 ? "s" : ""} à la prestation`}
    </Button>
  );
}

function Ecarts({ ecarts }: { ecarts: EcartPlan[] | null }) {
  if (ecarts === null) return null;
  return (
    <section className="space-y-2" aria-label="Changements du plan">
      <h2 className="titre-section">Depuis l'export précédent</h2>
      {ecarts.length === 0 ? (
        <p className="text-sm text-fg-muted">Aucun changement.</p>
      ) : (
        <ul className="liste">
          {ecarts.map((e) => (
            <li key={`${e.genre} ${e.nom}`} className="px-3 py-2.5 text-sm">
              <span className="block break-words font-medium">{e.nom}</span>
              <span className="text-fg-muted">{resumeEcart(e)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Fichier({
  plan,
  envoi,
  onFichier,
  onRetirer,
}: {
  plan: PlanMvr;
  envoi: boolean;
  onFichier?: (f: File) => Promise<void>;
  onRetirer?: () => void;
}) {
  const date = new Date(plan.importe_le).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <section className="space-y-3" aria-label="Fichier du plan">
      <h2 className="titre-section">Fichier</h2>
      <div className="text-sm">
        <p className="break-words font-medium">{plan.nom_fichier}</p>
        <p className="text-fg-muted">
          Déposé le {date}
          {plan.importe_par && ` par ${plan.importe_par}`}
        </p>
      </div>
      {onFichier && (
        <div className="flex gap-2">
          <ZoneFichier
            envoi={envoi}
            onFichier={onFichier}
            className="h-11 flex-1 gap-2 px-4 text-sm font-semibold"
          >
            <Icon name="refresh" className="text-lg" />
            {envoi ? "Lecture du plan…" : "Remplacer"}
          </ZoneFichier>
          <Button variant="ghost" onClick={onRetirer} disabled={envoi}>
            Retirer
          </Button>
        </div>
      )}
    </section>
  );
}

function Lignes({ plan, onChoisir }: { plan: PlanMvr; onChoisir?: (l: LignePlan) => void }) {
  const groupes = useMemo(() => grouperPlan(plan.lignes), [plan.lignes]);
  return (
    <div className="space-y-5">
      {groupes.map((g) => (
        <section key={g.genre} className="space-y-2">
          <h2 className="text-sm font-medium text-fg-muted">
            {g.titre} · {g.lignes.reduce((n, l) => n + l.prevu, 0)}
          </h2>
          {g.genre === "son" && (
            <p className="text-sm text-fg-muted">
              Posé à titre indicatif : choisis le vrai matériel dans la prestation.
            </p>
          )}
          <ul className="liste">
            {g.lignes.map((l) => (
              <LigneMateriel
                key={l.nom}
                titre={l.nom}
                sous={<SousLigne ligne={l} />}
                icone={<Icon name={iconeLigne(l)} className="text-xl" />}
                droite={
                  <span className="w-12 text-right text-base font-semibold tabular-nums">
                    {l.prevu}
                  </span>
                }
                onOuvrir={onChoisir && l.genre !== "son" ? () => onChoisir(l) : undefined}
              />
            ))}
          </ul>
        </section>
      ))}
      {plan.lignes.length === 0 && (
        <p className="text-sm text-fg-muted">Ce plan ne contient aucun matériel.</p>
      )}
      {plan.decor > 0 && (
        <p className="text-sm text-fg-muted">
          {plan.decor} élément{plan.decor > 1 ? "s" : ""} de décor non listé
          {plan.decor > 1 ? "s" : ""}.
        </p>
      )}
      {plan.lignes.some((l) => l.genre === "praticable" || l.genre === "pont") && (
        <p className="text-sm text-fg-muted">
          À prévoir aussi, absents du plan : embases, pieds de praticable, câbles.
        </p>
      )}
    </div>
  );
}

function SousLigne({ ligne: l }: { ligne: LignePlan }) {
  const precisions = [
    l.modele_nom !== l.nom && l.modele_nom,
    l.manquant > 0 && l.loueurs.length > 0 && `loué chez ${l.loueurs.join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      {etatsLigne(l).map((e) => (
        <Badge key={e.label} {...e} />
      ))}
      {precisions && <span>{precisions}</span>}
      {l.genre === "ecran" && l.prevu > 0 && (
        <span>
          {l.objets} écran{l.objets > 1 ? "s" : ""}, compté{l.objets > 1 ? "s" : ""} en dalles
        </span>
      )}
      {l.illisibles > 0 && (
        <span>
          {l.illisibles} écran{l.illisibles > 1 ? "s" : ""} sans dimensions, à compter à la main
        </span>
      )}
      {l.en_trop > 0 && <span>{l.en_trop} de plus dans la prestation que sur le plan</span>}
    </>
  );
}

/** Choisir à quel modèle du Parc correspond un type du plan. */
function Association({
  prestaId,
  ligne,
  onFermer,
  onChange,
}: {
  prestaId: number;
  ligne: LignePlan | null;
  onFermer: () => void;
  onChange: (p: PlanMvr) => void;
}) {
  // La feuille garde son contenu pendant qu'elle repart.
  const [affichee, setAffichee] = useState(ligne);
  if (ligne && ligne !== affichee) setAffichee(ligne);
  return (
    <Feuille
      ouverte={ligne !== null}
      titre={affichee?.nom ?? ""}
      onFermer={onFermer}
      voileFerme
      hauteurFixe
    >
      {affichee && (
        <ChoixModele
          key={`${affichee.genre} ${affichee.nom}`}
          prestaId={prestaId}
          ligne={affichee}
          onChange={onChange}
        />
      )}
    </Feuille>
  );
}

function ChoixModele({
  prestaId,
  ligne,
  onChange,
}: {
  prestaId: number;
  ligne: LignePlan;
  onChange: (p: PlanMvr) => void;
}) {
  const cats = useCategories();
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const choisir = async (choix: { modele_id?: number; ignorer?: boolean }) => {
    setEnvoi(true);
    setErreur(null);
    try {
      onChange(
        await api<PlanMvr>(`/prestations/${prestaId}/plan/correspondances`, {
          method: "PUT",
          body: { genre: ligne.genre, nom: ligne.nom, ...choix },
        }),
      );
    } catch (err) {
      setErreur(message(err));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        {ligne.modele_nom
          ? `Associé à « ${ligne.modele_nom} ». Cherche un autre modèle pour changer.`
          : "À quel modèle du Parc correspond-il ?"}{" "}
        Ce choix vaudra pour tous les plans.
      </p>
      <ModeleField
        value={null}
        onChange={(m: Modele | null) => m && !envoi && void choisir({ modele_id: m.id })}
        categories={cats ?? []}
      />
      {erreur && (
        <p role="alert" className="text-sm text-danger-fg">
          {erreur}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!ligne.ignore && (
          <Button variant="ghost" disabled={envoi} onClick={() => void choisir({ ignorer: true })}>
            Ignorer ce type
          </Button>
        )}
        {ligne.memorise && (
          <Button variant="ghost" disabled={envoi} onClick={() => void choisir({})}>
            Oublier ce choix
          </Button>
        )}
      </div>
    </div>
  );
}
