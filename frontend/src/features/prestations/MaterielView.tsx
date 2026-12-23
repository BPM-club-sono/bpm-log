import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { quantitatifsParmi } from "@/lib/equipmentMirror";
import type { Allocation, ModeleDispo, PrestationDetail } from "@/lib/types";
import { formatPrix } from "@/features/specs/format";
import { Icon } from "@/shared/Icon";
import { NombreSeul, Quantite } from "@/shared/Quantite";
import { useToast } from "@/shared/Toast";
import { ArbrePresta, type Flight, type Pile } from "./ArbrePresta";
import { allocsDe, arbrePresta } from "./arbrePresta";
import { FiltresPresta } from "./FiltresPresta";
import { filtrerPresta, optionsFiltre } from "./filtrePresta";
import { cleModele } from "./modeleLabels";
import { estHs, nomAllocAffiche, STATUT_ALLOC_LABEL } from "./presta";
import { useFileActions } from "./useFileActions";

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

const cleUnite = (a: Allocation) =>
  a.equipment_modele_id == null
    ? null
    : cleModele({
        modele_id: a.equipment_modele_id,
        fournisseur_id: a.equipment_externe ? (a.fournisseur_id ?? null) : null,
      });

/** Le matériel prévu : consulter pour tous, ajuster les quantités si `editable`. */
export function MaterielView({
  detail,
  allocs,
  editable,
  onReload,
}: {
  detail: PrestationDetail;
  allocs: Allocation[];
  editable: boolean;
  onReload: () => Promise<void>;
}) {
  const { toast } = useToast();
  // "tous" | "interne" | String(fournisseur_id) — un loueur précis.
  const [filtre, setFiltre] = useState("tous");
  const [dispos, setDispos] = useState<Map<string, ModeleDispo>>(new Map());
  // Ce que l'écran montre avant la réponse du serveur.
  const [retraits, setRetraits] = useState<Record<number, Retrait>>({});
  const [plus, setPlus] = useState<Record<string, number>>({});
  const [quantites, setQuantites] = useState<Record<number, number>>({});

  const lireDispos = useCallback(async () => {
    if (!editable) return;
    try {
      const lignes = await api<ModeleDispo[]>(`/prestations/${detail.id}/modeles`);
      setDispos(new Map(lignes.map((l) => [cleModele(l), l])));
    } catch {
      // Sans ce compte, + reste inactif : l'écran d'ajout prend le relais.
    }
  }, [detail.id, editable]);
  useEffect(() => void lireDispos(), [lireDispos]);

  const idsAlloues = allocs.map((a) => a.equipment_id).join(",");
  // Requête vivante : à la première visite, le miroir du parc arrive après la page.
  const quantitatifs =
    useLiveQuery(
      () => quantitatifsParmi(idsAlloues ? idsAlloues.split(",").map(Number) : []),
      [idsAlloues],
    ) ?? AUCUN;

  const envoyer = useFileActions(
    async () => {
      await Promise.all([onReload(), lireDispos()]);
      setPlus({});
      setQuantites({});
      setRetraits((r) => Object.fromEntries(Object.entries(r).filter(([, x]) => x.parti)));
    },
    (e) => {
      toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
      setRetraits({});
    },
  );

  const present = (a: Allocation) => {
    const r = retraits[a.equipment_id];
    return !(r?.parti && r.alloc.id === a.id);
  };
  const affichees = useMemo(() => {
    const connus = new Set(allocs.map((a) => a.equipment_id));
    const restes = Object.values(retraits).filter((r) => !connus.has(r.alloc.equipment_id));
    return [...allocs, ...restes.map((r) => r.alloc)];
  }, [allocs, retraits]);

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

  // Une unité (quantité 1) affiche son état dès qu'il apprend quelque chose ; un lot, ses comptes.
  const complementLigne = (a: Allocation) => {
    if (!present(a)) return <span>Retiré</span>;
    const infos = [
      a.quantite > 1
        ? a.quantite_sortie > 0 &&
          `${a.quantite_sortie} sortis, ${a.quantite_retournee} rentrés`
        : a.statut !== "Planifie" && STATUT_ALLOC_LABEL[a.statut],
      a.prix_unitaire != null && `${formatPrix(a.prix_unitaire)}/u`,
    ].filter(Boolean);
    return infos.length > 0 ? <span>{infos.join(", ")}</span> : null;
  };

  const { visibles } = filtrerPresta(affichees, { filtre, q: "" });
  const nbHs = allocs.filter((a) => estHs(a) && present(a)).length;

  return (
    <div className="space-y-3">
      {nbHs > 0 && (
        <p className="flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger-fg">
          <Icon name="warning" className="text-xl" />
          {nbHs} unité{nbHs > 1 ? "s" : ""} HS dans la prestation : à remplacer.
        </p>
      )}
      <FiltresPresta options={optionsFiltre(allocs)} valeur={filtre} onChange={setFiltre} />
      <ArbrePresta
        noeuds={arbrePresta(visibles)}
        iconeLigne={() => <Icon name="label" className="text-xl" />}
        complementLigne={complementLigne}
        droiteLigne={droiteLigne}
        // Ligne ajoutée hors ligne (id négatif) : pas encore de fiche à ouvrir.
        lienLigne={(a) => (a.equipment_id > 0 ? `/inventaire/${a.equipment_id}` : undefined)}
        resumePile={(p) => {
          const n = p.unites.filter(present).length;
          return n === 0 ? "Retiré" : `${n} unité${n > 1 ? "s" : ""}`;
        }}
        actionsPile={actionsPile}
        resumeFlight={(f) => {
          if (!present(f.alloc)) return "Retiré, avec son contenu";
          const n = f.enfants.flatMap(allocsDe).filter(present).length;
          return `Caisse, ${n} article${n > 1 ? "s" : ""}`;
        }}
        actionsFlight={actionsFlight}
      />
      {visibles.length === 0 && (
        <p className="py-8 text-center text-sm text-fg-muted">Aucun matériel prévu.</p>
      )}
    </div>
  );
}
