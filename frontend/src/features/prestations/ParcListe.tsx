import { useEffect, useRef, useState } from "react";
import { BadgeLocation } from "@/features/materiel/Badges";
import { LigneEquipement } from "@/features/materiel/LigneEquipement";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { cleModele } from "@/features/materiel/piles";
import { STATUT_BLOQUANT } from "@/features/materiel/statuts";
import { api, ApiError } from "@/lib/api";
import { nomAffiche } from "@/lib/nomAffiche";
import type { Allocation, EquipmentListItem, ModeleDispo } from "@/lib/types";
import { Icon } from "@/shared/Icon";
import { Quantite } from "@/shared/Quantite";
import { useToast } from "@/shared/Toast";
import { libelleDispo } from "./modeleLabels";
import { cleUnite, type LigneParc } from "./rechercheMateriel";
import { useAllouer } from "./useAllouer";
import { useFileActions } from "./useFileActions";

const CONFIRM_RETRAIT =
  "Les unités restantes sont déjà reçues ou rangées dans un flight. En retirer une de la " +
  "prestation ?\n\nElle reste dans le parc (et dans son flight) ; son tarif sort de la presta.";

const AUCUNE: ReadonlySet<number> = new Set();

/** Coche : déjà dans la prestation. On le voit en parcourant, sans lire les nombres. */
const icone = (n: number, repos: string) =>
  n > 0 ? (
    <Icon name="check_circle" className="text-xl text-accent-fg" />
  ) : (
    <Icon name={repos} className="text-xl" />
  );

/** Le parc, dosable depuis une prestation. Les comptes sont ceux de la prestation, sauf
 *  les fiches de `ancre` (comptées ailleurs à l'écran). Chaque ligne garde sa place. */
export function ParcListe({
  prestaId,
  lignes: lignesServeur,
  allocs: allocsServeur,
  ancre = AUCUNE,
  onReload,
}: {
  prestaId: number;
  lignes: LigneParc[];
  allocs: Allocation[];
  ancre?: ReadonlySet<number>;
  /** Recharge les allocations et les comptes, une fois les gestes envoyés. */
  onReload: () => Promise<unknown>;
}) {
  const { toast } = useToast();
  const allouer = useAllouer(prestaId);
  // Ce que l'écran montre avant la réponse du serveur.
  const [ecarts, setEcarts] = useState<Record<string, number>>({});
  const [quantites, setQuantites] = useState<Record<number, number>>({});
  /** Allocation de chaque objet, à jour même avant le rechargement. */
  const idsAlloc = useRef(new Map<number, number>());
  useEffect(() => {
    idsAlloc.current = new Map(allocsServeur.map((a) => [a.equipment_id, a.id]));
  }, [allocsServeur]);

  const { envoyer, vues } = useFileActions(
    { lignes: lignesServeur, allocs: allocsServeur },
    {
      recharger: onReload,
      finir: () => {
        setEcarts({});
        setQuantites({});
      },
      onErreur: (e) =>
        toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error"),
    },
  );
  const { allocs } = vues;
  // La recherche décide des lignes ; seuls leurs comptes sont figés.
  const figees = new Map(vues.lignes.map((l) => [l.cle, l]));
  const lignes = lignesServeur.map((l) => figees.get(l.cle) ?? l);

  const comptes = new Map<string, number>();
  const presents = new Set<string>();
  for (const a of allocs) {
    const cle = cleUnite(a);
    if (cle) presents.add(cle);
    if (cle && !ancre.has(a.equipment_id)) comptes.set(cle, (comptes.get(cle) ?? 0) + 1);
  }

  function doser(m: ModeleDispo, pas: 1 | -1) {
    const cle = cleModele(m);
    // Plus d'unité libre : le retrait touche du matériel déjà reçu ou en flight.
    const force = pas === -1 && m.retirables_libres + (ecarts[cle] ?? 0) <= 0;
    if (force && !window.confirm(CONFIRM_RETRAIT)) return;
    setEcarts((e) => ({ ...e, [cle]: (e[cle] ?? 0) + pas }));
    envoyer(() =>
      api(`/prestations/${prestaId}/modeles/${m.modele_id}/${pas === 1 ? "ajout" : "retrait"}`, {
        method: "POST",
        body: { fournisseur_id: m.fournisseur_id, ...(force ? { force: true } : {}) },
      }),
    );
  }

  function fixer(e: EquipmentListItem, n: number) {
    const alloc = allocs.find((a) => a.equipment_id === e.id);
    const voulu = Math.max(0, n);
    if (voulu === 0 && alloc && alloc.statut !== "Planifie") {
      if (!window.confirm("Ce matériel est déjà sorti. Le retirer de la prestation ?")) return;
    }
    // Jamais moins que ce qui est déjà sorti, sauf retrait complet confirmé.
    const quantite = voulu === 0 ? 0 : Math.max(voulu, alloc?.quantite_sortie ?? 0);
    setQuantites((v) => ({ ...v, [e.id]: quantite }));
    envoyer(async () => {
      if (quantite > 0) {
        idsAlloc.current.set(e.id, (await allouer(e.id, quantite)).id);
        return;
      }
      const id = idsAlloc.current.get(e.id);
      if (id === undefined) return;
      await api(`/prestations/${prestaId}/allocations/${id}`, { method: "DELETE" });
      idsAlloc.current.delete(e.id);
    });
  }

  const ligneModele = (m: ModeleDispo) => {
    const cle = cleModele(m);
    const ecart = ecarts[cle] ?? 0;
    const n = Math.max(0, (comptes.get(cle) ?? 0) + ecart);
    const dispo = m.dispo - ecart;
    // Déjà là dans un flight : « 0 dispo en plus ». « 0 sur 4 » ferait croire à une absence.
    const deja = presents.has(cle) ? 1 : n;
    return (
      <LigneMateriel
        key={cle}
        testid={`modele-${m.nom}${m.fournisseur_nom ? ` · ${m.fournisseur_nom}` : ""}`}
        titre={nomAffiche(m)}
        icone={icone(n, "category")}
        sous={
          <>
            {m.fournisseur_id !== null && <BadgeLocation code={m.fournisseur_code} />}
            <span>{libelleDispo({ alloues: deja, dispo, total: m.total })}</span>
          </>
        }
        droite={
          <Quantite
            valeur={n}
            onMoins={n > 0 ? () => doser(m, -1) : undefined}
            onPlus={dispo > 0 ? () => doser(m, 1) : undefined}
            libelleMoins={`Retirer un ${m.nom}`}
            libellePlus={`Ajouter un ${m.nom}`}
          />
        }
      />
    );
  };

  const ligneObjet = (e: EquipmentListItem) => {
    const n = quantites[e.id] ?? allocs.find((a) => a.equipment_id === e.id)?.quantite ?? 0;
    const enNombre = e.quantite !== null;
    const hs = STATUT_BLOQUANT[e.statut_actuel];
    const pris = !hs && e.occupe_par ? `Pris · ${e.occupe_par.presta_nom}` : null;
    const ajoutable = !hs && !pris && (enNombre || n === 0);
    return (
      <LigneEquipement
        key={`objet-${e.id}`}
        testid={`objet-${e.nom}`}
        item={e}
        lien={null}
        icone={icone(n, e.est_contenant ? "inventory_2" : "label")}
        texte={
          pris ??
          (e.est_contenant
            ? "Caisse, contenu inclus"
            : e.quantite
              ? `${e.quantite.actuelle} ${e.quantite.unite ? `${e.quantite.unite} ` : ""}au parc`
              : e.barcode_uid)
        }
        droite={
          <Quantite
            valeur={n}
            onMoins={n > 0 ? () => fixer(e, n - 1) : undefined}
            onPlus={ajoutable ? () => fixer(e, n + 1) : undefined}
            onSaisir={enNombre && ajoutable ? (x) => fixer(e, x) : undefined}
            libelleSaisie={`Quantité de ${e.nom}`}
            libelleMoins={`Retirer ${e.nom}`}
            libellePlus={`Ajouter ${e.nom}`}
          />
        }
      />
    );
  };

  return (
    <ul className="liste">
      {lignes.map((l) => (l.kind === "modele" ? ligneModele(l.modele) : ligneObjet(l.objet)))}
    </ul>
  );
}
