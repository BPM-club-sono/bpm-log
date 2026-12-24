import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ModeleField } from "@/features/equipment/ModeleField";
import { lienSur } from "@/features/fournisseurs/lienSur";
import { RechercheArticles } from "@/features/fournisseurs/RechercheArticles";
import { useArticle } from "@/features/fournisseurs/useArticle";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { useCategories } from "@/features/materiel/useCategories";
import { api } from "@/lib/api";
import type { ArticleResume, Fournisseur, LignePlan, ReferencePlan } from "@/lib/types";
import { Badge } from "@/shared/Badge";
import { Button } from "@/shared/Button";
import { CHAMP } from "@/shared/Champ";
import { Icon } from "@/shared/Icon";
import { Quantite } from "@/shared/Quantite";
import { Squelette } from "@/shared/Squelette";
import { cleReference, motifReference, optionsParLoueur } from "./planMvr";

export interface Actions {
  /** Change les choix retenus pour tous les plans (corps de `/plan/correspondances`). */
  corriger: (choix: Record<string, unknown>) => void;
  /** Ce que BPM fournit à cette prestation ; null revient au calcul automatique. */
  repartir: (bpm: number | null) => void;
  retenir: (reference: ReferencePlan) => void;
}

/** Tout ce qu'on peut décider pour le type sélectionné : BPM d'abord, puis les loueurs. */
export function Propositions({
  ligne: l,
  catalogueVide,
  surlignee,
  onSurligner,
  actions,
  onEntree,
}: {
  ligne: LignePlan;
  catalogueVide: boolean;
  /** Entrée sur une référence du groupe. */
  onEntree: (cle: string) => void;
  /** `cleReference` de la proposition qu'Entrée retiendrait. */
  surlignee: string | null;
  onSurligner: (cle: string) => void;
  /** Absentes pour qui consulte seulement. */
  actions?: Actions;
}) {
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h2 className="titre-section break-words">{l.nom}</h2>
        <p className="text-sm text-fg-muted">
          {l.prevu} à prévoir
          {l.genre === "ecran" && " en dalles"}
          {l.bpm > 0 && ` · ${l.bpm} chez BPM`}
          {l.a_louer > 0 && ` · ${l.a_louer} à louer`}
        </p>
      </header>
      {l.genre === "son" ? (
        <p className="text-sm text-fg-muted">
          Posé à titre indicatif : choisis le vrai matériel dans la prestation.
        </p>
      ) : l.ignore ? (
        <div className="space-y-3">
          <p className="text-sm text-fg-muted">
            Ce type est ignoré, sur tous les plans : il ne compte nulle part.
          </p>
          {actions && (
            <Button variant="ghost" onClick={() => actions.corriger({ ignorer: false })}>
              Ne plus ignorer
            </Button>
          )}
        </div>
      ) : (
        <>
          <Bpm ligne={l} actions={actions} />
          <Loueurs
            ligne={l}
            catalogueVide={catalogueVide}
            surlignee={surlignee}
            onSurligner={onSurligner}
            actions={actions}
            onEntree={onEntree}
          />
        </>
      )}
    </div>
  );
}

function Section({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section aria-label={titre} className="space-y-2">
      <h3 className="text-sm font-medium text-fg-muted">{titre}</h3>
      {children}
    </section>
  );
}

function Bpm({ ligne: l, actions }: { ligne: LignePlan; actions?: Actions }) {
  const cats = useCategories();
  const [association, setAssociation] = useState(false);
  const ouvreur = useRef<HTMLElement | null>(null);
  const fermer = () => {
    setAssociation(false);
    ouvreur.current?.focus();
  };
  const details = [
    l.deja > 0 && `${l.deja} déjà dans la prestation`,
    l.a_ajouter > 0 && `${l.a_ajouter} à ajouter`,
    l.loue > 0 && `${l.loue} déjà loué${l.loue > 1 ? "s" : ""} dans la prestation`,
  ]
    .filter(Boolean)
    .join(", ");

  // Ce que BPM peut fournir, ou pourquoi il ne fournit rien.
  const etat =
    l.modele_id === null
      ? "Aucun modèle associé."
      : l.bpm_max > 0
        ? `${l.bpm_max} possible${l.bpm_max > 1 ? "s" : ""} au plus`
        : l.loue === l.prevu && l.prevu > 0
          ? "Rien à prendre : tout est déjà loué."
          : l.bpm_parc === 0
            ? "BPM n'en a pas."
            : "Aucune libre à ces dates.";

  return (
    <Section titre="Chez BPM">
      <div className="space-y-3 rounded-2xl bg-surface p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-48 flex-1">
            <p className="break-words font-medium">{l.modele_nom ?? "Rien au Parc"}</p>
            <p className="text-sm text-fg-muted">
              {etat}
              {details && ` · ${details}`}
            </p>
            {l.a_louer > 0 && l.loueurs.length > 0 && (
              <p className="text-sm text-fg-muted">
                Le Parc en a {l.bpm_parc > 0 && "aussi "}en location chez {l.loueurs.join(", ")}.
              </p>
            )}
          </div>
          {actions && (
            <Button
              variant="ghost"
              aria-expanded={association}
              onClick={(e) => {
                ouvreur.current = e.currentTarget;
                setAssociation(!association);
              }}
            >
              {l.modele_id === null ? "Associer un modèle du Parc" : "Changer de modèle"}
            </Button>
          )}
          {l.bpm_max > 0 && (
            <Quantite
              valeur={l.bpm}
              onMoins={actions && l.bpm > 0 ? () => actions.repartir(l.bpm - 1) : undefined}
              onPlus={actions && l.bpm < l.bpm_max ? () => actions.repartir(l.bpm + 1) : undefined}
              onSaisir={actions ? (n) => actions.repartir(Math.min(n, l.bpm_max)) : undefined}
              libelleMoins="Un de moins chez BPM"
              libellePlus="Un de plus chez BPM"
              libelleSaisie="Quantité chez BPM"
            />
          )}
        </div>
        {l.repartition_perimee && (
          <p className="text-sm text-warning-fg">
            Le plan a changé la quantité de ce type : la répartition a été recalculée.
          </p>
        )}
        {actions && (l.repartition_manuelle || l.repartition_perimee) && (
          <Button variant="ghost" onClick={() => actions.repartir(null)}>
            Répartition automatique
          </Button>
        )}
        {association && actions && (
          <div className="space-y-2">
            <p className="text-sm text-fg-muted">Ce choix vaudra pour tous les plans.</p>
            <ModeleField
              value={null}
              onChange={(m) => {
                if (!m) return;
                actions.corriger({ modele_id: m.id });
                fermer();
              }}
              categories={cats ?? []}
            />
            {l.memorise && (
              <Button
                variant="ghost"
                onClick={() => {
                  actions.corriger({ modele_id: null });
                  fermer();
                }}
              >
                Rapprochement automatique
              </Button>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

type Volet = "catalogue" | "libre" | null;

function Loueurs({
  ligne: l,
  catalogueVide,
  surlignee,
  onSurligner,
  actions,
  onEntree,
}: {
  ligne: LignePlan;
  catalogueVide: boolean;
  surlignee: string | null;
  onSurligner: (cle: string) => void;
  actions?: Actions;
  onEntree: (cle: string) => void;
}) {
  const [volet, setVolet] = useState<Volet>(null);
  const groupes = optionsParLoueur(l);
  const retenue = l.reference && cleReference(l.reference);
  const ouvreur = useRef<HTMLElement | null>(null);
  const fermer = () => {
    setVolet(null);
    ouvreur.current?.focus();
  };
  const choisir = (r: ReferencePlan) => {
    actions?.retenir(r);
    setVolet(null);
  };
  const basculer = (v: Volet, bouton: HTMLElement) => {
    ouvreur.current = bouton;
    setVolet(volet === v ? null : v);
  };
  // Le groupe a ses propres flèches, qui désignent sans retenir.
  const dansLeGroupe = (e: KeyboardEvent<HTMLDivElement>) => {
    const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    const i = radios.indexOf(e.target as HTMLElement);
    if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (pas) {
      e.preventDefault();
      radios[(i + pas + radios.length) % radios.length].focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) onEntree(radios[i].dataset.reference!);
    }
  };

  return (
    <Section titre={l.a_louer > 0 ? `À louer · ${l.a_louer}` : "Chez un loueur"}>
      {l.a_louer === 0 && (
        <p className="text-sm text-fg-muted">Rien à louer avec cette répartition.</p>
      )}
      {catalogueVide && (
        <p className="text-sm text-fg-muted">
          Aucun catalogue de loueur pour l'instant : ajoutes-en un depuis{" "}
          <Link to="/fournisseurs" className="font-medium text-accent-fg underline">
            Fournisseurs
          </Link>
          , ou prends une ligne libre.
        </p>
      )}
      {!catalogueVide && groupes.length === 0 && (
        <p className="text-sm text-fg-muted">
          Rien d'assez proche dans le catalogue : cherche-le, ou prends une ligne libre.
        </p>
      )}
      {groupes.length > 0 && (
        <div
          role={actions ? "radiogroup" : undefined}
          aria-label={actions ? "Référence à louer" : undefined}
          onKeyDown={actions ? dansLeGroupe : undefined}
          className="space-y-3"
        >
          {groupes.map((g) => (
            <div key={g.fournisseur_id} className="space-y-1">
              <p className="text-sm font-semibold">{g.nom}</p>
              <ul className="liste">
                {g.options.map((r, rang) => {
                  const cle = cleReference(r);
                  const choisie = cle === retenue;
                  const url = r.url ? lienSur(r.url) : undefined;
                  return (
                    <LigneMateriel
                      key={cle}
                      titre={
                        r.article_id === null ? `Ligne libre : ${l.nom}` : (r.article_nom ?? "")
                      }
                      sous={
                        <>
                          {!actions && choisie && <Badge ton="info" label="Retenue" />}
                          <Precisions reference={r} />
                        </>
                      }
                      icone={
                        actions && (
                          <Icon
                            name={choisie ? "check_circle" : "radio_button_unchecked"}
                            className={`text-xl ${choisie ? "text-accent-fg" : ""}`}
                          />
                        )
                      }
                      droite={
                        url && (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Voir la fiche chez ${g.nom}`}
                            title={`Voir la fiche chez ${g.nom}`}
                            className="appui flex h-11 w-11 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-muted"
                          >
                            <Icon name="open_in_new" className="text-xl" />
                          </a>
                        )
                      }
                      onOuvrir={actions ? () => choisir(r) : undefined}
                      bouton={{
                        role: "radio",
                        "aria-checked": choisie,
                        "data-reference": cle,
                        // Sans surlignée, la tabulation entre par la première.
                        tabIndex:
                          cle === surlignee || (!surlignee && g === groupes[0] && rang === 0)
                            ? 0
                            : -1,
                        onFocus: () => onSurligner(cle),
                        // En pointillés tant que ce n'est pas retenu.
                        className:
                          cle === surlignee
                            ? `outline-2 !rounded-xl outline-accent-fg ${choisie ? "outline" : "outline-dashed"}`
                            : undefined,
                      }}
                    />
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      {actions && (
        <div className="flex flex-wrap gap-2">
          {!catalogueVide && (
            <Button
              variant="ghost"
              aria-expanded={volet === "catalogue"}
              onClick={(e) => basculer("catalogue", e.currentTarget)}
            >
              <Icon name="search" className="text-xl" />
              Chercher dans le catalogue
            </Button>
          )}
          <Button
            variant="ghost"
            aria-expanded={volet === "libre"}
            onClick={(e) => basculer("libre", e.currentTarget)}
          >
            Ligne libre
          </Button>
          {l.reference_choisie && (
            <Button variant="ghost" onClick={() => actions.corriger({ reference: null })}>
              Choix automatique
            </Button>
          )}
          <Button variant="ghost" onClick={() => actions.corriger({ ignorer: true })}>
            Ignorer ce type
          </Button>
        </div>
      )}
      {volet && (
        <div onKeyDown={(e) => e.key === "Escape" && fermer()}>
          {volet === "catalogue" ? (
            <Recherche
              onChoisir={(choix) => {
                actions?.corriger({ reference: choix });
                fermer();
              }}
            />
          ) : (
            <LigneLibre
              onChoisir={(fournisseur_id) => {
                actions?.corriger({
                  reference: { fournisseur_id, article_id: null, declinaison_id: null },
                });
                fermer();
              }}
            />
          )}
        </div>
      )}
    </Section>
  );
}

function Precisions({ reference: r }: { reference: ReferencePlan }) {
  const piece = [r.declinaison_libelle, r.declinaison_code].filter(Boolean).join(", ");
  const motif = motifReference(r);
  return (
    <>
      {r.confiance && (
        <Badge
          ton={r.confiance === "sur" ? "success" : "warning"}
          label={r.confiance === "sur" ? "Sûr" : "Probable"}
        />
      )}
      {r.retiree && <Badge ton="danger" icon="warning" label="Retirée du catalogue" />}
      <span>{[piece, motif, r.marque].filter(Boolean).join(" · ")}</span>
      {r.article_id === null && <span>Partira sous le nom du plan.</span>}
      {r.motif === "equivalent" && (
        <span className="basis-full text-warning-fg">
          Équivalent, à ne pas mélanger sur un même montage.
        </span>
      )}
    </>
  );
}

interface Choix {
  fournisseur_id: number;
  article_id: number;
  declinaison_id: number | null;
}

/** Recherche libre ; une fiche à plusieurs longueurs demande laquelle. */
function Recherche({ onChoisir }: { onChoisir: (choix: Choix) => void }) {
  const [article, setArticle] = useState<ArticleResume | null>(null);
  return article ? (
    <Longueur article={article} onChoisir={onChoisir} onRetour={() => setArticle(null)} />
  ) : (
    <RechercheArticles autoFocus onChoisir={setArticle} />
  );
}

function Longueur({
  article: resume,
  onChoisir,
  onRetour,
}: {
  article: ArticleResume;
  onChoisir: (choix: Choix) => void;
  onRetour: () => void;
}) {
  const { article, erreur } = useArticle(resume.id);
  const vivantes = article?.declinaisons.filter((d) => !d.retire_le);
  const choix = (declinaison_id: number | null) => ({
    fournisseur_id: resume.fournisseur_id,
    article_id: resume.id,
    declinaison_id,
  });

  // Rien à demander : une seule pièce possible.
  useEffect(() => {
    if (vivantes && vivantes.length < 2) onChoisir(choix(vivantes[0]?.id ?? null));
  }, [article]); // eslint-disable-line react-hooks/exhaustive-deps

  if (erreur) return <p className="text-sm text-danger-fg">Produit indisponible.</p>;
  if (!vivantes) return <Squelette lignes={3} />;
  return (
    <div className="space-y-2">
      <p className="text-sm">
        <span className="font-medium">{resume.nom}</span> : laquelle ?
      </p>
      <div className="flex flex-wrap gap-2">
        {vivantes.map((d, i) => (
          <Button
            key={d.id}
            autoFocus={i === 0}
            variant="ghost"
            onClick={() => onChoisir(choix(d.id))}
          >
            {d.libelle} · {d.code}
          </Button>
        ))}
        <Button variant="ghost" onClick={onRetour}>
          Revenir à la recherche
        </Button>
      </div>
    </div>
  );
}

function LigneLibre({ onChoisir }: { onChoisir: (fournisseurId: number) => void }) {
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const [choisi, setChoisi] = useState<number | "">("");
  useEffect(() => {
    api<Fournisseur[]>("/fournisseurs").then(setFournisseurs, () => setErreur(true));
  }, []);

  if (erreur) return <p className="text-sm text-danger-fg">Fournisseurs indisponibles.</p>;
  if (!fournisseurs) return <Squelette lignes={1} />;
  if (fournisseurs.length === 0) {
    return <p className="text-sm text-fg-muted">Ajoute d'abord un fournisseur.</p>;
  }
  return (
    <div className="flex gap-2">
      <select
        autoFocus
        value={choisi}
        onChange={(e) => setChoisi(e.target.value ? Number(e.target.value) : "")}
        aria-label="Loueur de la ligne libre"
        className={CHAMP}
      >
        <option value="">Quel loueur ?</option>
        {fournisseurs.map((f) => (
          <option key={f.id} value={f.id}>
            {f.nom}
          </option>
        ))}
      </select>
      <Button disabled={choisi === ""} onClick={() => choisi !== "" && onChoisir(choisi)}>
        Prendre
      </Button>
    </div>
  );
}
