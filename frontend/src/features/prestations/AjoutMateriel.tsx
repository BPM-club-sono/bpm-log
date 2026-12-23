import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { normaliser } from "@/lib/barcode";
import { nomAffiche } from "@/lib/nomAffiche";
import type { Allocation, EquipmentListItem, ModeleDispo } from "@/lib/types";
import { useEnLigne } from "@/lib/useEnLigne";
import { Icon } from "@/shared/Icon";
import { Quantite } from "@/shared/Quantite";
import { SearchInput } from "@/shared/SearchInput";
import { useToast } from "@/shared/Toast";
import { BadgeHs, BadgeLocation } from "./BadgesAlloc";
import { LigneMateriel } from "./LigneMateriel";
import { cleModele, libelleDispo } from "./modeleLabels";
import { STATUT_BLOQUANT } from "./presta";
import { useFileActions } from "./useFileActions";

const DEBOUNCE_MS = 300;
const MAX_OBJETS = 8;

const CONFIRM_RETRAIT =
  "Les unités restantes sont déjà reçues ou rangées dans un flight. En retirer une de la " +
  "prestation ?\n\nElle reste dans le parc (et dans son flight) ; son tarif sort de la presta.";

/** Ce que la section « Modèles » ne couvre pas : les flights et les fiches sans modèle
 *  (le serveur choisit lui-même l'unité d'un modèle). */
const horsModele = (e: EquipmentListItem) => !!e.est_contenant || !e.modele_id;

interface AjoutMaterielProps {
  prestaId: number;
  allocs: Allocation[];
  /** Recharge les allocations, une fois les gestes envoyés. */
  onReload: () => Promise<void>;
  /** « Créer « texte » comme nouvelle fiche ». */
  onCreer: (nom: string) => void;
}

/** Chercher et doser. Une frappe interroge les modèles et le parc ; chaque résultat garde
 *  sa place et montre combien il y en a déjà dans la prestation.
 *  Entrée sur un code-barres exact ajoute directement la fiche.
 *  En ligne seulement (les comptes sont l'état du serveur à l'instant T). */
export function AjoutMateriel({ prestaId, allocs, onReload, onCreer }: AjoutMaterielProps) {
  const { toast } = useToast();
  const enLigne = useEnLigne();
  const [saisie, setSaisie] = useState("");
  const [modeles, setModeles] = useState<ModeleDispo[]>([]);
  const [objets, setObjets] = useState<EquipmentListItem[]>([]);
  /** Texte auquel répondent les résultats affichés : « Aucun résultat » n'est vrai qu'après. */
  const [repondu, setRepondu] = useState("");
  const [ecarts, setEcarts] = useState<Record<string, number>>({});
  const [quantites, setQuantites] = useState<Record<number, number>>({});
  const [code, setCode] = useState(false);
  /** Allocation de chaque objet, à jour même avant le rechargement. */
  const idsAlloc = useRef(new Map<number, number>());
  useEffect(() => {
    idsAlloc.current = new Map(allocs.map((a) => [a.equipment_id, a.id]));
  }, [allocs]);
  const q = saisie.trim();

  const envoyer = useFileActions(
    async () => {
      await onReload();
      setQuantites({});
    },
    (e) => toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error"),
  );

  useEffect(() => {
    if (!enLigne || !q) {
      setModeles([]);
      setObjets([]);
      setRepondu("");
      return;
    }
    // Une réponse lente ne doit pas écraser celle d'une frappe plus récente.
    let perime = false;
    const t = setTimeout(async () => {
      const enc = encodeURIComponent(q);
      const [m, o] = await Promise.allSettled([
        api<ModeleDispo[]>(`/prestations/${prestaId}/modeles?q=${enc}`),
        api<EquipmentListItem[]>(`/equipments?q=${enc}&pour_presta=${prestaId}`),
      ]);
      if (perime) return;
      setModeles(m.status === "fulfilled" ? m.value : []);
      setObjets(o.status === "fulfilled" ? o.value.filter(horsModele).slice(0, MAX_OBJETS) : []);
      setRepondu(q);
    }, DEBOUNCE_MS);
    return () => {
      perime = true;
      clearTimeout(t);
    };
  }, [prestaId, q, enLigne]);

  function doser(row: ModeleDispo, pas: 1 | -1) {
    const cle = cleModele(row);
    // Plus d'unité libre : le retrait touche du matériel déjà reçu ou en flight.
    const force = pas === -1 && row.retirables_libres + Math.min(0, ecarts[cle] ?? 0) <= 0;
    if (force && !window.confirm(CONFIRM_RETRAIT)) return;
    const bouger = (n: number) => setEcarts((e) => ({ ...e, [cle]: (e[cle] ?? 0) + n }));
    bouger(pas);
    envoyer(async () => {
      try {
        const maj = await api<ModeleDispo>(
          `/prestations/${prestaId}/modeles/${row.modele_id}/${pas === 1 ? "ajout" : "retrait"}`,
          {
            method: "POST",
            body: { fournisseur_id: row.fournisseur_id, ...(force ? { force: true } : {}) },
          },
        );
        setModeles((prev) => prev.map((r) => (cleModele(r) === cle ? maj : r)));
      } finally {
        bouger(-pas);
      }
    });
  }

  async function allouer(id: number, quantite: number): Promise<void> {
    const res = await api<Allocation>(`/prestations/${prestaId}/allocations`, {
      method: "POST",
      // Contenu toujours demandé : sans effet pour une fiche qui n'est pas un flight.
      body: { equipment_id: id, quantite, inclure_contenu: true },
    });
    idsAlloc.current.set(id, res.id);
    const n = res.contenu_ignore ?? 0;
    if (n > 0) {
      const s = n > 1 ? "s" : "";
      toast(`${n} objet${s} du flight non ajouté${s} (HS ou déjà pris).`, "info");
    }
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
      if (quantite > 0) return allouer(e.id, quantite);
      const id = idsAlloc.current.get(e.id);
      if (id === undefined) return;
      await api(`/prestations/${prestaId}/allocations/${id}`, { method: "DELETE" });
      idsAlloc.current.delete(e.id);
    });
  }

  async function entreeCode() {
    if (!q || code) return;
    setCode(true);
    try {
      const fiche = await api<{ id: number; nom: string }>(
        `/equipments/by-barcode/${encodeURIComponent(normaliser(q))}`,
      );
      if (idsAlloc.current.has(fiche.id)) {
        toast(`« ${fiche.nom} » est déjà dans la prestation.`, "info");
        return;
      }
      await allouer(fiche.id, 1);
      setSaisie("");
      toast(`« ${fiche.nom} » ajouté.`, "success");
      await onReload();
    } catch (e) {
      // 404 : ce n'est pas un code, les résultats restent affichés.
      if (!(e instanceof ApiError && e.status === 404)) {
        toast(e instanceof ApiError ? e.message : "Erreur réseau. Réessaie.", "error");
      }
    } finally {
      setCode(false);
    }
  }

  const aucun = enLigne && q !== "" && repondu === q && modeles.length + objets.length === 0;

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 -mx-4 bg-bg px-4 py-2">
        <SearchInput
          autoFocus
          value={saisie}
          onChange={setSaisie}
          placeholder="Modèle, nom ou code…"
          aria-label="Chercher du matériel à ajouter"
          autoComplete="off"
          enterKeyHint="search"
          disabled={!enLigne}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void entreeCode();
            }
          }}
        />
      </div>

      {!enLigne && (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Icon name="cloud_off" className="text-xl" />
          Ajout de matériel disponible en ligne.
        </p>
      )}
      {enLigne && !q && (
        <p className="text-sm text-fg-muted">
          Tape un modèle, le nom d'une caisse, ou scanne un code. Le + ajoute, le − retire.
        </p>
      )}

      {modeles.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-fg-muted">Modèles</h2>
          <ul className="liste">
            {modeles.map((r) => {
              const ecart = ecarts[cleModele(r)] ?? 0;
              const vu = { ...r, alloues: r.alloues + ecart, dispo: r.dispo - ecart };
              return (
                <LigneMateriel
                  key={cleModele(r)}
                  testid={`modele-${r.nom}${r.fournisseur_nom ? ` · ${r.fournisseur_nom}` : ""}`}
                  titre={nomAffiche(r)}
                  icone={<Icon name="category" className="text-xl" />}
                  sous={
                    <>
                      {r.fournisseur_nom && <BadgeLocation code={r.fournisseur_code} />}
                      <span>{libelleDispo(vu)}</span>
                    </>
                  }
                  droite={
                    <Quantite
                      valeur={vu.alloues}
                      onMoins={r.retirables + ecart > 0 ? () => doser(r, -1) : undefined}
                      onPlus={vu.dispo > 0 ? () => doser(r, 1) : undefined}
                      libelleMoins={`Retirer un ${r.nom}`}
                      libellePlus={`Ajouter un ${r.nom}`}
                    />
                  }
                />
              );
            })}
          </ul>
        </section>
      )}

      {objets.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-fg-muted">Flights et objets</h2>
          <ul className="liste">
            {objets.map((e) => {
              const n =
                quantites[e.id] ?? allocs.find((a) => a.equipment_id === e.id)?.quantite ?? 0;
              const enNombre = e.type !== "standard";
              const hs = STATUT_BLOQUANT[e.statut_actuel];
              const pris = !hs && e.occupe_par ? `Pris · ${e.occupe_par.presta_nom}` : null;
              const ajoutable = !hs && !pris && (enNombre || n === 0);
              return (
                <LigneMateriel
                  key={e.id}
                  testid={`objet-${e.nom}`}
                  titre={nomAffiche(e)}
                  icone={
                    <Icon name={e.est_contenant ? "inventory_2" : "label"} className="text-xl" />
                  }
                  sous={
                    <>
                      {hs && <BadgeHs label={hs} />}
                      <span>
                        {pris ??
                          (e.est_contenant
                            ? "Caisse, contenu inclus"
                            : enNombre
                              ? "En quantité"
                              : e.barcode_uid)}
                      </span>
                    </>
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
            })}
          </ul>
        </section>
      )}

      {aucun && <p className="text-sm text-fg-muted">Aucun résultat pour « {q} ».</p>}

      {enLigne && q && (
        <button
          type="button"
          onClick={() => onCreer(q)}
          className="appui flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium text-accent-fg hover:bg-accent-soft"
        >
          <Icon name="add" className="text-xl" />
          <span className="min-w-0 truncate">Créer « {q} » comme nouvelle fiche…</span>
        </button>
      )}
    </div>
  );
}
