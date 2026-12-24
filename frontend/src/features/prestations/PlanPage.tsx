import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { api, ApiError } from "@/lib/api";
import type { EcartPlan, LignePlan, PlanMvr, PrestationDetail, ReferencePlan } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { useOrdinateur } from "@/lib/useOrdinateur";
import { Button } from "@/shared/Button";
import { Entete } from "@/shared/Entete";
import { Icon } from "@/shared/Icon";
import { LienBouton } from "@/shared/LienBouton";
import { Puce, Puces } from "@/shared/Puce";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ListePlan } from "./ListePlan";
import {
  avecBpm,
  avecReference,
  bilanPlan,
  cleLigne,
  cleReference,
  nomReference,
  optionsParLoueur,
  prochainAChoisir,
  resumeEcart,
} from "./planMvr";
import { Propositions, type Actions } from "./Propositions";
import { SelectionPlanProvider, useSelectionPlan } from "./selectionPlan";
import { StructurePlan } from "./structure/StructurePlan";
import { useStructure } from "./structure/useStructure";
import { usePrestation } from "./usePrestation";

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Il faut du réseau pour le plan.";

/** Plan Vectorworks d'une prestation : ce qui vient de BPM, ce qui se loue. Réservé aux
 *  ordinateurs : ailleurs, rien du plan n'est chargé. */
export function PlanPage() {
  const id = Number(useParams().id);
  const ordinateur = useOrdinateur();
  const { detail, loading, error } = usePrestation(id);

  if (loading && !detail) return <Squelette fiche />;
  if (ordinateur && detail) return <Plan key={id} detail={detail} />;
  return (
    <div className="space-y-3">
      <Entete retour={retour(id, detail)} titre={TITRE} />
      {!ordinateur ? (
        <p className="text-sm text-fg-muted">Ouvre le plan sur un ordinateur.</p>
      ) : (
        <p className="text-sm text-danger-fg">{error}</p>
      )}
    </div>
  );
}

const TITRE = "Plan Vectorworks";
const retour = (id: number, detail: PrestationDetail | null) => ({
  to: `/prestations/${id}`,
  label: detail?.nom ?? "Prestation",
});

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
  // Les choix partent un par un : le dernier état du serveur est le bon.
  const file = useRef(Promise.resolve());
  const enAttente = useRef(0);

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

  /** Tout ce qui change le plan passe ici, un par un, et seule la réponse au dernier demandé
   *  s'affiche : une réponse en retard ne fait pas revenir un plan retiré ou remplacé. */
  const enfiler = useCallback(
    (tache: () => Promise<PlanMvr | null>, surEchec: (err: unknown) => void) => {
      enAttente.current += 1;
      file.current = file.current.then(async () => {
        let suite: PlanMvr | null | undefined;
        try {
          suite = await tache();
        } catch (err) {
          surEchec(err);
          suite = await api<PlanMvr | null>(`/prestations/${id}/plan`).catch(() => undefined);
        }
        enAttente.current -= 1;
        if (enAttente.current === 0 && suite !== undefined) setPlan(suite);
      });
    },
    [id],
  );
  const signaler = (err: unknown) => toast(message(err), "error");

  const deposer = (fichier: File) => {
    setEnvoi(true);
    setEchec(null);
    const corps = new FormData();
    corps.append("fichier", fichier);
    enfiler(
      () =>
        api<PlanMvr>(`/prestations/${id}/plan`, { method: "PUT", body: corps }).finally(() =>
          setEnvoi(false),
        ),
      (err) => setEchec(message(err)),
    );
  };

  /** Enregistre un choix. `optimiste` montre la ligne sans attendre. */
  const envoyer = (chemin: string, body: object, optimiste?: LignePlan) => {
    if (optimiste) {
      const cle = cleLigne(optimiste);
      setPlan(
        (p) => p && { ...p, lignes: p.lignes.map((l) => (cleLigne(l) === cle ? optimiste : l)) },
      );
    }
    enfiler(
      () => api<PlanMvr>(`/prestations/${id}/plan/${chemin}`, { method: "PUT", body }),
      signaler,
    );
  };

  const ajouter = () => {
    setAjout(true);
    enfiler(async () => {
      try {
        const r = await api<{ ajoutes: number; plan: PlanMvr }>(`/prestations/${id}/plan/ajout`, {
          method: "POST",
        });
        toast(
          r.ajoutes === 0
            ? "Rien à ajouter : quelqu'un d'autre a pris ce matériel."
            : `${r.ajoutes} objet${r.ajoutes > 1 ? "s ajoutés" : " ajouté"} à la prestation.`,
          r.ajoutes === 0 ? "info" : "success",
        );
        return r.plan;
      } finally {
        setAjout(false);
      }
    }, signaler);
  };

  const retirer = () => {
    if (!window.confirm("Retirer ce plan ? Le matériel déjà ajouté reste dans la prestation.")) {
      return;
    }
    enfiler(async () => {
      await api(`/prestations/${id}/plan`, { method: "DELETE" });
      return null;
    }, signaler);
  };

  const gere = (user?.role === "Admin" || user?.role === "Staff") && enLigne;
  const terminee = detail.statut === "Terminee";
  const alerte = (echec ?? (!enLigne && "Il faut du réseau pour le plan.")) || null;

  return (
    <div className="flex h-full flex-col gap-3">
      <Entete
        retour={retour(id, detail)}
        titre={TITRE}
        action={
          plan && (
            <>
              <Fichier
                envoi={envoi}
                onFichier={gere ? deposer : undefined}
                onRetirer={gere ? retirer : undefined}
              />
              {gere && !terminee && <Ajouter plan={plan} loading={ajout} onAjouter={ajouter} />}
            </>
          )
        }
      >
        {plan && <NomFichier plan={plan} />}
      </Entete>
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
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Bilan plan={plan} />
            {gere && <Demandes presta={id} plan={plan} />}
          </div>
          {gere && terminee && (
            <p className="text-sm text-fg-muted">
              Prestation clôturée : rouvre-la pour ajouter du matériel.
            </p>
          )}
          {!plan.presta_datee && (
            <p className="text-sm text-fg-muted">
              Sans date, « disponible » ne tient pas compte des autres prestations.
            </p>
          )}
          <Ecarts ecarts={plan.ecarts} />
          <SelectionPlanProvider lignes={plan.lignes}>
            <Choix
              presta={id}
              plan={plan}
              enLigne={enLigne}
              envoyer={gere ? envoyer : undefined}
            />
          </SelectionPlanProvider>
        </>
      )}
    </div>
  );
}

/** L'écran de choix : les types et la structure à gauche, les propositions du type sélectionné
 *  à droite. Chaque zone défile pour soi : la structure reste sous les yeux.
 *  Clavier : ↑ ↓ changent de type, ← → de proposition, Entrée la retient et passe au
 *  prochain « à choisir ». */
function Choix({
  presta,
  plan,
  enLigne,
  envoyer,
}: {
  presta: number;
  plan: PlanMvr;
  enLigne: boolean;
  envoyer?: (chemin: string, body: object, optimiste?: LignePlan) => void;
}) {
  const { lignes, courante, selectionner } = useSelectionPlan();
  const [params, setParams] = useSearchParams();
  const seulementAChoisir = params.get("voir") === "choisir";
  const liste = useRef<HTMLDivElement>(null);
  const panneau = useRef<HTMLDivElement>(null);
  const ecran = useRef<HTMLDivElement>(null);
  const structure = useStructure(presta, plan.importe_le, enLigne);
  const [marque, setMarque] = useState<{ ligne: string; reference: string } | null>(null);

  const cle = courante && cleLigne(courante);
  const nbAChoisir = lignes.filter((l) => l.a_choisir).length;
  // La ligne ouverte reste là une fois réglée : elle ne fuit pas sous les yeux.
  const visibles = seulementAChoisir
    ? lignes.filter((l) => l.a_choisir || cleLigne(l) === cle)
    : lignes;
  const options =
    courante && !courante.ignore ? optionsParLoueur(courante).flatMap((g) => g.options) : [];
  const connues = options.map(cleReference);
  // Une désignation ne vaut que tant qu'on reste sur la ligne.
  if (marque && marque.ligne !== cle) setMarque(null);
  const designee =
    marque && marque.ligne === cle && connues.includes(marque.reference) ? marque.reference : null;
  // D'office, seule la référence retenue se surligne : un « probable » se désigne.
  const retenue =
    courante?.reference && !courante.reference.retiree ? cleReference(courante.reference) : null;
  const surlignee = designee ?? retenue;

  const noeud = (c: string) =>
    [...(liste.current?.querySelectorAll<HTMLElement>("[data-cle]") ?? [])].find(
      (n) => n.dataset.cle === c,
    );
  const aller = (suivante: string) => {
    selectionner(suivante);
    noeud(suivante)?.focus();
  };
  /** Une pièce choisie dans la structure : sa ligne vient à l'écran, filtre compris. */
  const [montrer, setMontrer] = useState<string | null>(null);
  const choisirDansLaVue = useCallback(
    (choisie: string) => {
      selectionner(choisie);
      setMontrer(choisie);
    },
    [selectionner],
  );
  useEffect(() => {
    if (montrer === null) return;
    noeud(montrer)?.scrollIntoView({ block: "nearest" });
    setMontrer(null);
  }, [montrer]);
  // La ligne ouverte d'office se montre aussi, mais sans faire défiler la page.
  useEffect(() => {
    const [cadre, ligne] = [
      liste.current,
      liste.current?.querySelector("[data-cle][aria-current]"),
    ];
    if (!cadre || !ligne) return;
    const [c, l] = [cadre.getBoundingClientRect(), ligne.getBoundingClientRect()];
    if (l.bottom > c.bottom) cadre.scrollTop += (l.top + l.bottom - c.top - c.bottom) / 2;
  }, []);
  useFocusGarde(ecran, panneau, liste);

  const actions: Actions | undefined =
    envoyer && courante
      ? {
          corriger: (choix) =>
            envoyer("correspondances", { genre: courante.genre, nom: courante.nom, ...choix }),
          repartir: (bpm) => {
            envoyer(
              "repartition",
              { genre: courante.genre, nom: courante.nom, bpm },
              avecBpm(courante, bpm ?? courante.bpm),
            );
          },
          retenir: (r: ReferencePlan) =>
            envoyer(
              "correspondances",
              {
                genre: courante.genre,
                nom: courante.nom,
                reference: {
                  fournisseur_id: r.fournisseur_id,
                  article_id: r.article_id,
                  declinaison_id: r.declinaison_id,
                },
              },
              avecReference(courante, r),
            ),
        }
      : undefined;

  /** Entrée : retient la référence surlignée et passe au prochain « à choisir ». Sans rien à
   *  louer, on passe sans rien enregistrer : le choix vaudrait pour tous les plans. */
  const entree = (reference: string | null) => {
    if (!courante || !cle) return;
    if (courante.a_louer > 0) {
      const choisie = options.find((r) => cleReference(r) === reference);
      if (!choisie || !actions) return;
      const dejaChoisie =
        courante.reference_choisie &&
        courante.reference &&
        cleReference(courante.reference) === reference;
      if (!dejaChoisie) actions.retenir(choisie);
    }
    const suivante = prochainAChoisir(lignes, cle);
    if (suivante) aller(suivante);
  };

  const clavier = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !cle) return;
    const cible = e.target as HTMLElement;
    // Depuis la page ou la liste seulement : ailleurs, les touches gardent leur sens.
    const page = cible === document.body || cible.tagName === "MAIN";
    if (!page && !liste.current?.contains(cible)) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const i = visibles.findIndex((l) => cleLigne(l) === cle);
      const j = i + (e.key === "ArrowDown" ? 1 : -1);
      const suivante = visibles[Math.max(0, Math.min(visibles.length - 1, j))];
      if (suivante) aller(cleLigne(suivante));
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && connues.length > 0) {
      e.preventDefault();
      const pas = e.key === "ArrowRight" ? 1 : -1;
      const depart = surlignee ? connues.indexOf(surlignee) : pas > 0 ? -1 : 0;
      const reference = connues[(depart + pas + connues.length) % connues.length];
      setMarque({ ligne: cle, reference });
      // Le focus reste sur la liste ; la proposition, elle, vient sous les yeux.
      [...(panneau.current?.querySelectorAll<HTMLElement>("[data-reference]") ?? [])]
        .find((n) => n.dataset.reference === reference)
        ?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && (page || cible.matches("[data-cle]")) && !e.repeat) {
      e.preventDefault();
      entree(surlignee);
    }
  };
  const dernier = useRef(clavier);
  useEffect(() => {
    dernier.current = clavier;
  });
  useEffect(() => {
    const ecouter = (e: KeyboardEvent) => dernier.current(e);
    window.addEventListener("keydown", ecouter);
    return () => window.removeEventListener("keydown", ecouter);
  }, []);

  const voir = (choisir: boolean) =>
    setParams(choisir ? { voir: "choisir" } : {}, { replace: true });

  const disposition = structure.etat === "absente" || !courante ? "sans" : "structure";

  return (
    <div ref={ecran} className={`grid gap-x-6 gap-y-3 ${GRILLES[disposition]}`}>
      <div className="flex min-h-0 flex-col gap-2 [grid-area:liste]">
        <div className="space-y-1">
          <Puces label="Pièces affichées" toutVoir>
            <Puce active={!seulementAChoisir} onClick={() => voir(false)}>
              Tout
            </Puce>
            <Puce active={seulementAChoisir} onClick={() => voir(true)}>
              À choisir · {nbAChoisir} type{nbAChoisir > 1 ? "s" : ""}
            </Puce>
          </Puces>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span>
              <Touche>↑</Touche> <Touche>↓</Touche> pièce
            </span>
            {envoyer && (
              <>
                <span>
                  <Touche>←</Touche> <Touche>→</Touche> proposition
                </span>
                <span>
                  <Touche>Entrée</Touche> retenir et suivre
                </span>
              </>
            )}
          </p>
        </div>
        {seulementAChoisir && nbAChoisir === 0 && (
          <p role="status" className="text-sm text-success-fg">
            Tout est choisi.
          </p>
        )}
        <div ref={liste} className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <ListePlan lignes={visibles} />
          <Notes plan={plan} />
        </div>
        {/* Les flèches gauche et droite ne déplacent pas le focus : on le dit. */}
        <p aria-live="polite" className="sr-only">
          {designee &&
            nomReference(
              options.find((r) => cleReference(r) === designee),
              courante,
            )}
        </p>
      </div>
      {courante && (
        <div className="min-h-0 [grid-area:structure]">
          <StructurePlan
            structure={structure}
            lignes={lignes}
            courante={courante}
            onChoisir={choisirDansLaVue}
          />
        </div>
      )}
      {courante && (
        <div
          key={cle}
          ref={panneau}
          role="region"
          aria-label="Propositions"
          className="min-h-0 overflow-y-auto p-1 [grid-area:propositions]"
        >
          <Propositions
            ligne={courante}
            catalogueVide={plan.catalogue_vide}
            surlignee={surlignee}
            onSurligner={(reference) => setMarque({ ligne: cleLigne(courante), reference })}
            actions={actions}
            onEntree={entree}
          />
        </div>
      )}
    </div>
  );
}

/** L'écran remplit la fenêtre, sans jamais descendre sous une hauteur où l'on travaille :
 *  en dessous, c'est la page qui défile. */
const GRILLES = {
  // Trois colonnes s'il y a la place ; sinon la structure au-dessus des propositions, et la
  // liste garde sa hauteur.
  structure:
    "flex-1 min-h-[36rem] grid-cols-[19rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,1fr)] [grid-template-areas:'liste_structure'_'liste_propositions'] xl:min-h-[30rem] xl:grid-cols-[19rem_minmax(0,1fr)_minmax(0,26rem)] xl:grid-rows-[minmax(0,1fr)] xl:[grid-template-areas:'liste_structure_propositions']",
  sans: "flex-1 min-h-[30rem] grid-cols-[minmax(0,25rem)_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] [grid-template-areas:'structure_structure'_'liste_propositions'] xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]",
};

/** Une action du panneau peut faire disparaître le bouton qu'on vient d'utiliser : le focus
 *  revient à lui s'il existe encore, sinon à la ligne courante, jamais en haut de la page. */
function useFocusGarde(
  ecran: RefObject<HTMLElement | null>,
  panneau: RefObject<HTMLElement | null>,
  liste: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    let origine: HTMLButtonElement | null = null;
    const suivre = (e: Event) => {
      const cible = e.target as HTMLButtonElement;
      origine = panneau.current?.contains(cible) ? cible : null;
    };
    // Un clic dans le vide lâche le focus exprès.
    const lacher = () => {
      origine = null;
    };
    const veiller = new MutationObserver(() => {
      const actif = document.activeElement as HTMLButtonElement | null;
      if (!origine || (actif && actif !== document.body && !actif.disabled)) return;
      if (origine.isConnected && !origine.disabled) origine.focus();
      else liste.current?.querySelector<HTMLElement>("[aria-current]")?.focus();
    });
    document.addEventListener("focusin", suivre);
    document.addEventListener("pointerdown", lacher);
    if (ecran.current) {
      veiller.observe(ecran.current, {
        childList: true,
        subtree: true,
        attributeFilter: ["disabled"],
      });
    }
    return () => {
      document.removeEventListener("focusin", suivre);
      document.removeEventListener("pointerdown", lacher);
      veiller.disconnect();
    };
  }, [ecran, panneau, liste]);
}

function Touche({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-block min-w-5 rounded border border-line-strong px-1 text-center font-sans">
      {children}
    </kbd>
  );
}

function Notes({ plan }: { plan: PlanMvr }) {
  return (
    <>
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
  onFichier: (f: File) => void;
  className: string;
  children: ReactNode;
}) {
  const [survol, setSurvol] = useState(false);
  const surDepot = (e: DragEvent) => {
    e.preventDefault();
    setSurvol(false);
    const fichier = e.dataTransfer.files[0];
    if (fichier && !envoi) onFichier(fichier);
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
          if (fichier) onFichier(fichier);
        }}
      />
      {children}
    </label>
  );
}

function Depot({ envoi, onFichier }: { envoi: boolean; onFichier: (f: File) => void }) {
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

function Bilan({ plan }: { plan: PlanMvr }) {
  const b = bilanPlan(plan.lignes);
  const cases: [string, number, string?][] = [
    ["Pièces au plan", b.prevu],
    ["Chez BPM", b.bpm],
    ...b.loueurs.map((l): [string, number] => [`Chez ${l.nom}`, l.n]),
    ["Pièces à choisir", b.aChoisir, b.aChoisir > 0 ? "text-warning-fg" : undefined],
    ...(b.loue > 0 ? [["Déjà louées", b.loue] as [string, number]] : []),
  ];
  return (
    <section aria-label="Bilan du plan">
      <dl className="flex flex-wrap gap-2">
        {cases.map(([label, n, ton]) => (
          <div
            key={label}
            className="flex items-baseline gap-2 rounded-xl bg-surface px-3 py-1.5 shadow-card"
          >
            <dt className="text-sm text-fg-muted">{label}</dt>
            <dd className={`text-lg font-semibold tabular-nums ${ton ?? ""}`}>{n}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Un lien par loueur qui a au moins une pièce : sa demande de devis. */
function Demandes({ presta, plan }: { presta: number; plan: PlanMvr }) {
  const { loueurs } = bilanPlan(plan.lignes);
  if (loueurs.length === 0) return null;
  return (
    <nav aria-label="Demandes de devis" className="flex flex-wrap gap-2">
      {loueurs.map((l) => (
        <LienBouton
          key={l.id}
          to={`/prestations/${presta}/plan/demande/${l.id}`}
          icon="description"
        >
          Demande à {l.nom}
        </LienBouton>
      ))}
    </nav>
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
    <Button onClick={onAjouter} disabled={n === 0} loading={loading}>
      {n === 0 ? "Rien à ajouter" : `Ajouter ${n} objet${n > 1 ? "s" : ""} à la prestation`}
    </Button>
  );
}

function Ecarts({ ecarts }: { ecarts: EcartPlan[] | null }) {
  if (ecarts === null) return null;
  return (
    <section
      className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm"
      aria-label="Changements du plan"
    >
      <h2 className="font-medium">Depuis l'export précédent</h2>
      {ecarts.length === 0 ? (
        <p className="text-fg-muted">Aucun changement.</p>
      ) : (
        <ul className="contents">
          {ecarts.map((e) => (
            <li key={`${e.genre} ${e.nom}`} className="break-words">
              <span className="font-medium">{e.nom}</span>{" "}
              <span className="text-fg-muted">{resumeEcart(e)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NomFichier({ plan }: { plan: PlanMvr }) {
  const date = new Date(plan.importe_le).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <p className="text-sm">
      <span className="break-words font-medium">{plan.nom_fichier}</span>
      <span className="text-fg-muted">
        {" "}
        · déposé le {date}
        {plan.importe_par && ` par ${plan.importe_par}`}
      </span>
    </p>
  );
}

/** Remplacer ou retirer le fichier du plan. */
function Fichier({
  envoi,
  onFichier,
  onRetirer,
}: {
  envoi: boolean;
  onFichier?: (f: File) => void;
  onRetirer?: () => void;
}) {
  if (!onFichier) return null;
  return (
    <>
      <ZoneFichier
        envoi={envoi}
        onFichier={onFichier}
        className="h-11 gap-2 px-4 text-sm font-semibold"
      >
        <Icon name="refresh" className="text-lg" />
        {envoi ? "Lecture du plan…" : "Remplacer"}
      </ZoneFichier>
      <Button variant="ghost" onClick={onRetirer} disabled={envoi}>
        Retirer
      </Button>
    </>
  );
}
