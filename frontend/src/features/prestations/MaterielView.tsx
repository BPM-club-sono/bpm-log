import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { cheminDe } from "@/lib/categories";
import { quantitatifsParmi } from "@/lib/equipmentMirror";
import type { Allocation, PrestationDetail } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { formatPrix } from "@/features/specs/format";
import { Icon } from "@/shared/Icon";
import { NombreSeul, Quantite } from "@/shared/Quantite";
import { Puce, Puces } from "@/shared/Puce";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ArbrePresta, type ArbrePrestaProps, type Flight, type Pile } from "./ArbrePresta";
import { allocsDe, arbrePresta, type Noeud } from "./arbrePresta";
import { BarreMateriel, PucesCategorie } from "./BarreMateriel";
import { HorsLigne, ParcInjoignable } from "./EtatsParc";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { cleModele } from "./modeleLabels";
import { NouvelleFiche } from "./NouvelleFiche";
import { ParcListe } from "./ParcListe";
import { estHs, nomAllocAffiche, STATUT_ALLOC_LABEL } from "./presta";
import {
  categorieNoeud,
  chercherParc,
  cleUnite,
  dansCategorie,
  grouper,
  lignesParc,
  partager,
} from "./rechercheMateriel";
import { useEntreeCode } from "./useAllouer";
import { useFileActions } from "./useFileActions";
import { useFiltresMateriel } from "./useFiltresMateriel";
import { useCategories, useParc } from "./useParc";

const CONFIRM_POINTE =
  "Ce matériel est déjà reçu ou sorti. Le retirer de la prestation ? " +
  "Il reste dans le parc ; son tarif sort de la presta.";

const AUCUN: ReadonlySet<number> = new Set();

/** Ligne retirée pendant la visite : elle reste à sa place, à 0, pour que le doigt ne
 *  tombe pas sur la suivante. `parti` repasse à faux quand on annule. */
interface Retrait {
  alloc: Allocation;
  parti: boolean;
}

/** Le matériel prévu, rangé par catégorie : consulter pour tous, doser si `editable`.
 *  Chercher répond aux deux questions à la fois : est-ce déjà là, et sinon le parc en a-t-il ? */
export function MaterielView({
  detail,
  allocs: allocsServeur,
  editable,
  onReload,
}: {
  detail: PrestationDetail;
  allocs: Allocation[];
  editable: boolean;
  onReload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const enLigne = useEnLigne();
  const cats = useCategories();
  const filtres = useFiltresMateriel();
  const { parc: parcServeur, echec, charger, relire } = useParc(detail.id, editable && enLigne);
  const [saisie, setSaisie] = useState("");
  // Les fiches présentes à la dernière frappe (voir `partager`).
  const [ancre, setAncre] = useState<ReadonlySet<number>>(AUCUN);
  const q = saisie.trim();
  // Ce que l'écran montre avant la réponse du serveur.
  const [retraits, setRetraits] = useState<Record<number, Retrait>>({});
  const [plus, setPlus] = useState<Record<string, number>>({});
  const [quantites, setQuantites] = useState<Record<number, number>>({});

  const recharger = () => Promise.all([onReload(), relire()]);
  const rechargerTout = () => Promise.all([onReload(), charger()]);
  const { envoyer, vues } = useFileActions(
    { allocs: allocsServeur, parc: parcServeur },
    {
      recharger,
      finir: () => {
        setPlus({});
        setQuantites({});
        setRetraits((r) => Object.fromEntries(Object.entries(r).filter(([, x]) => x.parti)));
      },
      onErreur: (e) => {
        toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
        setRetraits({});
      },
    },
  );
  const { allocs, parc } = vues;

  const dispos = useMemo(
    () => new Map((parc?.modeles ?? []).map((m) => [cleModele(m), m])),
    [parc],
  );
  const entreeCode = useEntreeCode(detail.id, allocsServeur, rechargerTout);

  const idsAlloues = allocs.map((a) => a.equipment_id).join(",");
  // Requête vivante : à la première visite, le miroir du parc arrive après la page.
  const quantitatifs =
    useLiveQuery(
      () => quantitatifsParmi(idsAlloues ? idsAlloues.split(",").map(Number) : []),
      [idsAlloues],
    ) ?? AUCUN;

  const present = (a: Allocation) => {
    const r = retraits[a.equipment_id];
    return !(r?.parti && r.alloc.id === a.id);
  };
  const affichees = useMemo(() => {
    const connus = new Set(allocs.map((a) => a.equipment_id));
    const restes = Object.values(retraits).filter((r) => !connus.has(r.alloc.equipment_id));
    return [...allocs, ...restes.map((r) => r.alloc)];
  }, [allocs, retraits]);

  const idsPresents = new Set(affichees.map((a) => a.equipment_id));
  const parentAlloue = (a: Allocation) =>
    a.equipment_contenant_id != null && idsPresents.has(a.equipment_contenant_id);

  const url = `/prestations/${detail.id}/allocations`;

  function remettre(lignes: Allocation[]) {
    setRetraits((r) => ({
      ...r,
      ...Object.fromEntries(lignes.map((a) => [a.equipment_id, { alloc: a, parti: false }])),
    }));
    for (const a of lignes) {
      envoyer(() =>
        api(url, {
          method: "POST",
          body: { equipment_id: a.equipment_id, quantite: a.quantite },
        }),
      );
    }
  }

  /** Retire `tete` (une caisse emporte `dedans`). Annulable, sauf ce qui est déjà pointé :
   *  là, on demande avant, parce que le pointage ne reviendrait pas. */
  function retirer(tete: Allocation, nom: string, dedans: Allocation[] = []) {
    const lignes = [tete, ...dedans];
    const pointe = lignes.some((a) => a.statut !== "Planifie");
    if (pointe && !window.confirm(CONFIRM_POINTE)) return;
    setRetraits((r) => ({
      ...r,
      ...Object.fromEntries(lignes.map((a) => [a.equipment_id, { alloc: a, parti: true }])),
    }));
    envoyer(() => api(`${url}/${tete.id}`, { method: "DELETE" }));
    toast(`${nom} : retiré.`, "success", {
      cle: "retrait",
      ...(pointe ? {} : { action: { label: "Annuler", faire: () => remettre(lignes) } }),
    });
  }

  function ajouterUnite(a: Allocation, cle: string) {
    setPlus((p) => ({ ...p, [cle]: (p[cle] ?? 0) + 1 }));
    envoyer(() =>
      api(`/prestations/${detail.id}/modeles/${a.equipment_modele_id}/ajout`, {
        method: "POST",
        body: { fournisseur_id: a.equipment_externe ? (a.fournisseur_id ?? null) : null },
      }),
    );
  }

  function fixer(a: Allocation, n: number) {
    // Jamais moins que ce qui est déjà sorti.
    const q = Math.max(n, a.quantite_sortie, 1);
    setQuantites((v) => ({ ...v, [a.id]: q }));
    envoyer(() => api(url, { method: "POST", body: { equipment_id: a.equipment_id, quantite: q } }));
  }

  /** Reste-t-il une unité libre de ce modèle ? */
  const libre = (cle: string | null) =>
    cle !== null && (dispos.get(cle)?.dispo ?? 0) - (plus[cle] ?? 0) > 0;

  const droiteLigne = (a: Allocation, enfant: boolean) => {
    const la = present(a);
    const q = la ? (quantites[a.id] ?? a.quantite) : 0;
    if (!editable || a.id <= 0) return <NombreSeul valeur={q} />;
    const nom = nomAllocAffiche(a);
    const oter = la ? () => retirer(a, nom) : undefined;
    if (a.quantite > 1 || quantitatifs.has(a.equipment_id)) {
      return (
        <Quantite
          valeur={q}
          onMoins={q > 1 ? () => fixer(a, q - 1) : oter}
          onPlus={la ? () => fixer(a, q + 1) : () => remettre([a])}
          onSaisir={la ? (n) => (n < 1 ? oter?.() : fixer(a, n)) : undefined}
          libelleSaisie={`Quantité de ${nom}`}
          libelleMoins={`Retirer un ${nom}`}
          libellePlus={`Ajouter un ${nom}`}
        />
      );
    }
    const cle = enfant ? null : cleUnite(a);
    return (
      <Quantite
        valeur={q + (la && cle ? (plus[cle] ?? 0) : 0)}
        onMoins={oter}
        onPlus={!la ? () => remettre([a]) : libre(cle) ? () => ajouterUnite(a, cle!) : undefined}
        libelleMoins={`Retirer un ${nom}`}
        libellePlus={`Ajouter un ${nom}`}
      />
    );
  };

  const actionsPile = (p: Pile, enfant: boolean) => {
    const restantes = p.unites.filter(present);
    const cle = enfant ? null : cleUnite(p.unites[0]);
    const n = restantes.length + (cle ? (plus[cle] ?? 0) : 0);
    if (!editable) return <NombreSeul valeur={n} />;
    const nom = p.nomCourt ?? p.nom;
    // L'unité en panne part d'abord, puis la dernière qui n'a pas bougé.
    const cible =
      restantes.find(estHs) ??
      [...restantes].reverse().find((a) => a.statut === "Planifie") ??
      restantes[restantes.length - 1];
    return (
      <Quantite
        valeur={n}
        onMoins={cible ? () => retirer(cible, nomAllocAffiche(cible)) : undefined}
        onPlus={libre(cle) ? () => ajouterUnite(p.unites[0], cle!) : undefined}
        libelleMoins={`Retirer un ${nom}`}
        libellePlus={`Ajouter un ${nom}`}
      />
    );
  };

  const actionsFlight = (f: Flight) => {
    const la = present(f.alloc);
    if (!editable) return <NombreSeul valeur={1} />;
    const nom = nomAllocAffiche(f.alloc);
    const dedans = f.enfants.flatMap(allocsDe).filter(present);
    return (
      <Quantite
        valeur={la ? 1 : 0}
        onMoins={la ? () => retirer(f.alloc, `${nom} et son contenu`, dedans) : undefined}
        onPlus={la ? undefined : () => remettre(allocsDe(f))}
        libelleMoins={`Retirer ${nom} et son contenu`}
        libellePlus={`Remettre ${nom}`}
      />
    );
  };

  /** En cherchant, on se demande s'il en faut plus : dire ce qui reste au parc. */
  const resteAuParc = (cle: string | null) =>
    q && cle && dispos.has(cle)
      ? `${Math.max(0, dispos.get(cle)!.dispo - (plus[cle] ?? 0))} dispo en plus`
      : null;

  // Une unité (quantité 1) affiche son état dès qu'il apprend quelque chose ; un lot, ses comptes.
  const complementLigne = (a: Allocation) => {
    if (!present(a)) return <span>Retiré</span>;
    const infos = [
      a.quantite > 1
        ? a.quantite_sortie > 0 &&
          `${a.quantite_sortie} sortis, ${a.quantite_retournee} rentrés`
        : a.statut !== "Planifie" && STATUT_ALLOC_LABEL[a.statut],
      a.prix_unitaire != null && `${formatPrix(a.prix_unitaire)}/u`,
      a.quantite === 1 && !parentAlloue(a) && resteAuParc(cleUnite(a)),
    ].filter(Boolean);
    return infos.length > 0 ? <span>{infos.join(", ")}</span> : null;
  };

  const nbHs = allocs.filter((a) => estHs(a) && present(a)).length;

  function chercher(v: string) {
    setSaisie(v);
    setAncre(new Set(affichees.map((a) => a.equipment_id)));
  }

  const nbObjets = (noeuds: Noeud[]) =>
    noeuds
      .flatMap(allocsDe)
      .filter(present)
      .reduce((n, a) => n + (quantites[a.id] ?? a.quantite), 0);

  const { prevus, clesPrevues } = q
    ? partager(affichees, ancre)
    : { prevus: affichees, clesPrevues: new Set<string>() };
  const lignesAjout = useMemo(() => (parc ? lignesParc(parc.modeles, parc.fiches) : []), [parc]);
  const auParc = q && parc ? chercherParc(lignesAjout, parc.fiches, cats ?? [], q) : [];
  const clesAuParc = new Set(auParc.map((l) => l.cle));
  const aAjouter = auParc.filter((l) =>
    l.kind === "modele" ? !clesPrevues.has(l.cle) : !ancre.has(l.objet.id),
  );
  const garde = dansCategorie(cats ?? [], filtres.categorie);
  const selon = (provenance: string) => {
    const { visibles, ouvertsForces } = filtrerPresta(prevus, {
      filtre: provenance,
      q,
      categorieDe: (a) =>
        a.equipment_categorie_id ? cheminDe(cats ?? [], a.equipment_categorie_id) : null,
      // Trouvé au parc par le code d'une autre unité : la prestation en a, il faut le voir.
      aussi: (a) => clesAuParc.has(cleUnite(a) ?? ""),
    });
    return { noeuds: arbrePresta(visibles), ouvertsForces };
  };
  const { noeuds: trouves, ouvertsForces } = selon(filtres.provenance);
  const noeuds = trouves.filter((n) => garde(categorieNoeud(n, cats ?? [])));
  // Un filtre oublié ne doit pas faire croire qu'un matériel manque.
  const caches = filtres.actif ? nbObjets(selon("tous").noeuds) - nbObjets(noeuds) : 0;

  const rendus: Omit<ArbrePrestaProps, "noeuds"> = {
    ouvertsForces,
    iconeLigne: () => <Icon name="label" className="text-xl" />,
    complementLigne,
    droiteLigne,
    // Ligne ajoutée hors ligne (id négatif) : pas encore de fiche à ouvrir.
    lienLigne: (a) => (a.equipment_id > 0 ? `/inventaire/${a.equipment_id}` : undefined),
    resumePile: (p) => {
      const n = p.unites.filter(present).length;
      if (n === 0) return "Retiré";
      const reste = parentAlloue(p.unites[0]) ? null : resteAuParc(cleUnite(p.unites[0]));
      return [`${n} unité${n > 1 ? "s" : ""}`, reste].filter(Boolean).join(", ");
    },
    actionsPile,
    resumeFlight: (f) => {
      if (!present(f.alloc)) return "Retiré, avec son contenu";
      const n = f.enfants.flatMap(allocsDe).filter(present).length;
      return `Caisse, ${n} article${n > 1 ? "s" : ""}`;
    },
    actionsFlight,
  };

  const provenances = optionsFiltre(allocs).slice(1);
  if (nbHs > 0 || filtres.provenance === "hs") provenances.unshift({ valeur: "hs", libelle: "HS" });

  return (
    <div className="space-y-4">
      <BarreMateriel
        q={saisie}
        onQ={chercher}
        onEntree={() => editable && void entreeCode(q).then((ok) => ok && chercher(""))}
        label={editable ? "Chercher dans la prestation et le parc" : "Chercher dans la prestation"}
        filtre={filtres.actif}
        onEffacer={filtres.effacer}
      >
        {allocs.length === 0 ? (
          <p className="py-2 text-sm text-fg-muted">Rien à filtrer pour l'instant.</p>
        ) : (
          <>
            <Puces label="État et provenance">
              {provenances.map((o) => {
                const active = filtres.provenance === o.valeur;
                return (
                  <Puce
                    key={o.valeur}
                    active={active}
                    onClick={() => filtres.poser({ provenance: active ? null : o.valeur })}
                  >
                    {o.libelle}
                  </Puce>
                );
              })}
            </Puces>
            <PucesCategorie
              cats={cats ?? []}
              ids={arbrePresta(affichees).map((n) => categorieNoeud(n, cats ?? []))}
              valeur={filtres.categorie}
              onChange={(categorie) => filtres.poser({ categorie })}
            />
          </>
        )}
      </BarreMateriel>

      {nbHs > 0 && !q && !filtres.actif && (
        <button
          type="button"
          onClick={() => filtres.poser({ provenance: "hs" })}
          className="appui flex min-h-11 w-full items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-left text-sm text-danger-fg"
        >
          <Icon name="warning" className="text-xl" />
          <span className="min-w-0 flex-1">
            {nbHs} unité{nbHs > 1 ? "s" : ""} HS à remplacer
          </span>
          <Icon name="chevron_right" className="text-xl" />
        </button>
      )}

      {!cats && <Squelette />}

      {cats && !q && (
        <>
          {grouper(noeuds, cats, (n) => categorieNoeud(n, cats)).map((g) => (
            <section key={g.cle} className="space-y-2">
              {g.nom && (
                <h2 className="text-sm font-medium text-fg-muted">
                  {g.nom} · {nbObjets(g.items)}
                </h2>
              )}
              <ArbrePresta noeuds={g.items} {...rendus} />
            </section>
          ))}
          {noeuds.length === 0 && caches === 0 && (
            <p className="py-8 text-center text-sm text-fg-muted">
              Aucun matériel prévu.
              {editable && " Cherche un modèle, ou touche + pour parcourir le parc."}
            </p>
          )}
        </>
      )}

      {cats && q && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-fg-muted">Dans la prestation</h2>
          {noeuds.length > 0 ? (
            <ArbrePresta noeuds={noeuds} {...rendus} />
          ) : (
            caches === 0 && (
              <p className="text-sm">
                {prevus.length < affichees.length
                  ? "Ajouté, juste en dessous."
                  : "Pas dans la prestation."}
              </p>
            )
          )}
        </section>
      )}

      {cats && caches > 0 && (
        <button
          type="button"
          onClick={filtres.effacer}
          className="h-11 text-sm font-medium text-accent-fg"
        >
          {caches} objet{caches > 1 ? "s masqués" : " masqué"} par le filtre. Tout voir
        </button>
      )}

      {cats && q && editable && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-fg-muted">À ajouter depuis le parc</h2>
          {!enLigne ? (
            <HorsLigne />
          ) : !parc ? (
            echec ? (
              <ParcInjoignable onReessayer={charger} />
            ) : (
              <Squelette />
            )
          ) : (
            <>
              {aAjouter.length > 0 ? (
                <ParcListe
                  prestaId={detail.id}
                  lignes={aAjouter}
                  allocs={allocsServeur}
                  ancre={ancre}
                  onReload={recharger}
                />
              ) : (
                <p className="text-sm">Rien d'autre au parc.</p>
              )}
              <NouvelleFiche prestaId={detail.id} q={q} onCree={rechargerTout} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
