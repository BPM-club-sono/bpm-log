import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { optionsFournisseur, TOUS } from "@/features/materiel/filtreFournisseur";
import { cheminDe } from "@/lib/categories";
import { quantitatifsParmi } from "@/lib/equipmentMirror";
import type { Allocation, PrestationDetail } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { formatPrix } from "@/features/specs/format";
import { Icon } from "@/shared/Icon";
import { NombreSeul, Quantite } from "@/shared/Quantite";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ArbrePresta, type ArbrePrestaProps, type Flight, type Pile } from "./ArbrePresta";
import { allocsDe, arbrePresta, indexDescendants } from "./arbrePresta";
import { grouper } from "@/features/materiel/categories";
import { Groupes } from "@/features/materiel/Groupes";
import { BarreMateriel } from "@/features/materiel/BarreMateriel";
import { HorsLigne, ParcInjoignable } from "./EtatsParc";
import { filtrerPresta, fourniPar } from "./filtrePresta";
import {
  categoriesDe,
  ETATS_PRESTA,
  gardePresta,
  type EtatPresta,
} from "./filtresMateriel";
import type { FiltresMateriel } from "@/features/materiel/filtres";
import { MenuMateriel } from "@/features/materiel/MenuMateriel";
import { cleModele } from "@/features/materiel/piles";
import { NouvelleFiche } from "./NouvelleFiche";
import { ParcListe } from "./ParcListe";
import { estHs, nomAllocAffiche, STATUT_ALLOC_LABEL } from "./presta";
import {
  categorieNoeud,
  chercherParc,
  cleUnite,
  lignesParc,
  partager,
} from "./rechercheMateriel";
import { useEntreeCode } from "./useAllouer";
import { useFileActions } from "./useFileActions";
import { useCategories } from "@/features/materiel/useCategories";
import { useFiltresMateriel } from "@/features/materiel/useFiltresMateriel";
import { useParc } from "./useParc";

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
  const fournisseurs = optionsFournisseur(allocsServeur.map(fourniPar));
  const { filtres, actifs, poser, effacer } = useFiltresMateriel(
    ETATS_PRESTA,
    fournisseurs,
    cats ?? [],
    // Une prestation montre tout ce qui est prévu, loué compris.
    TOUS,
  );
  const [menu, setMenu] = useState(false);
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

  const descendantsDe = useMemo(() => indexDescendants(affichees), [affichees]);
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

  /** Retire `tete` ; un flight emporte tout son contenu, même filtré. Annulable, sauf ce qui est déjà pointé :
   *  là, on demande avant, parce que le pointage ne reviendrait pas. */
  function retirer(tete: Allocation, nom: string) {
    const lignes = [tete, ...descendantsDe(tete).filter(present)];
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
    return (
      <Quantite
        valeur={la ? 1 : 0}
        onMoins={la ? () => retirer(f.alloc, `${nom} et son contenu`) : undefined}
        onPlus={la ? undefined : () => remettre([f.alloc, ...descendantsDe(f.alloc)])}
        libelleMoins={`Retirer ${nom} et son contenu`}
        libellePlus={`Remettre ${nom}`}
      />
    );
  };

  const resumeCaisse = (a: Allocation) => {
    const n = descendantsDe(a).filter(present).length;
    return `Caisse, ${n} article${n > 1 ? "s" : ""}`;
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
      // Un flight dont le filtre écarte tout le contenu.
      descendantsDe(a).length > 0 && resumeCaisse(a),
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

  const quantite = (a: Allocation) => (present(a) ? (quantites[a.id] ?? a.quantite) : 0);
  const nbObjets = (liste: Allocation[]) => liste.reduce((n, a) => n + quantite(a), 0);

  const { prevus, clesPrevues } = q
    ? partager(affichees, ancre)
    : { prevus: affichees, clesPrevues: new Set<string>() };
  const lignesAjout = useMemo(() => (parc ? lignesParc(parc.modeles, parc.fiches) : []), [parc]);
  const auParc = q && parc ? chercherParc(lignesAjout, parc.fiches, cats ?? [], q) : [];
  const clesAuParc = new Set(auParc.map((l) => l.cle));
  const aAjouter = auParc.filter((l) =>
    l.kind === "modele" ? !clesPrevues.has(l.cle) : !ancre.has(l.objet.id),
  );
  const categorieDe = useMemo(
    () => categoriesDe(arbrePresta(affichees), cats ?? []),
    [affichees, cats],
  );
  const selon = (f: FiltresMateriel<EtatPresta> | null) =>
    filtrerPresta(prevus, {
      fournisseur: TOUS,
      q,
      categorieDe: (a) =>
        a.equipment_categorie_id ? cheminDe(cats ?? [], a.equipment_categorie_id) : null,
      // Trouvé au parc par le code d'une autre unité : la prestation en a, il faut le voir.
      aussi: (a) => clesAuParc.has(cleUnite(a) ?? ""),
      garde: f ? gardePresta(f, cats ?? [], categorieDe) : undefined,
    });
  const filtre = actifs.length > 0;
  const { visibles, ouvertsForces, trouves } = selon(filtre ? filtres : null);
  const noeuds = arbrePresta(visibles);
  const idsTrouves = new Set(trouves.map((a) => a.id));
  // Un filtre oublié ne doit pas faire croire qu'un matériel manque.
  const caches = filtre ? nbObjets(selon(null).trouves) - nbObjets(trouves) : 0;
  const rangeables = (liste: Allocation[]) =>
    liste.map((a) => ({ categorie_id: categorieDe(a), poids: quantite(a) }));
  // Une catégorie choisie : ses titres n'apprendraient rien, et un flight « Son » peut
  // contenir des lights.
  const groupes =
    filtres.categorie === "toutes"
      ? grouper(noeuds, cats ?? [], (n) => categorieNoeud(n, cats ?? []))
      : [{ cle: "filtre", nom: null, items: noeuds }];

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
      return resumeCaisse(f.alloc);
    },
    actionsFlight,
  };

  return (
    <div className="space-y-4">
      <BarreMateriel
        q={saisie}
        onQ={chercher}
        onEntree={() => editable && void entreeCode(q).then((ok) => ok && chercher(""))}
        label={editable ? "Chercher dans la prestation et le parc" : "Chercher dans la prestation"}
        actifs={actifs}
        onFiltrer={() => setMenu(true)}
      />
      <MenuMateriel
        ouvert={menu}
        titre="Filtrer la liste"
        mot="objet"
        cats={cats ?? []}
        filtres={filtres}
        etats={ETATS_PRESTA}
        fournisseurs={fournisseurs}
        tout={rangeables(prevus)}
        avec={(f) => rangeables(selon(f).trouves)}
        onPoser={poser}
        onEffacer={effacer}
        onFermer={() => setMenu(false)}
      />

      {nbHs > 0 && !q && !filtre && (
        <button
          type="button"
          onClick={() => poser({ etats: ["hs"] })}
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
          <Groupes
            groupes={groupes}
            compter={(items) =>
              nbObjets(items.flatMap(allocsDe).filter((a) => idsTrouves.has(a.id)))
            }
          >
            {(items) => <ArbrePresta noeuds={items} {...rendus} />}
          </Groupes>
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
          onClick={effacer}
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
