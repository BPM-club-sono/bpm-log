import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import type { Emplacement, EquipmentListItem } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { LigneMateriel } from "@/features/materiel/LigneMateriel";
import { ListeFiches } from "@/features/materiel/ListeFiches";
import { Icon } from "@/shared/Icon";
import { Entete } from "@/shared/Entete";
import { LienBouton } from "@/shared/LienBouton";
import { Squelette } from "@/shared/Squelette";

/**
 * Explorateur du rangement en navigation par niveaux (drill-down).
 *
 * Plutôt qu'un arbre indenté qui pousse tout vers la droite (illisible sur
 * mobile dès 3-4 niveaux), on n'affiche qu'un seul niveau à la fois sur toute
 * la largeur : taper un emplacement ou un contenant descend dedans, le fil
 * d'Ariane en haut permet de remonter. Les emplacements et items racine sont
 * chargés au montage ; le contenu d'un contenant est chargé à la volée.
 */

type Frame =
  | { kind: "emplacement"; id: number; nom: string }
  | { kind: "contenant"; id: number; nom: string };

const elements = (n: number) => `${n} élément${n > 1 ? "s" : ""}`;

export function ExplorerPage() {
  const { user } = useAuth();
  const canManage = user?.role === "Admin" || user?.role === "Staff";
  const [emplacements, setEmplacements] = useState<Emplacement[]>([]);
  const [racine, setRacine] = useState<EquipmentListItem[]>([]);
  const [contenuCache, setContenuCache] = useState<Record<number, EquipmentListItem[]>>(
    {},
  );
  const [path, setPath] = useState<Frame[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingContenu, setLoadingContenu] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [emp, eqs] = await Promise.all([
          api<Emplacement[]>("/emplacements"),
          api<EquipmentListItem[]>("/equipments?racine=true"),
        ]);
        setEmplacements(emp);
        setRacine(eqs);
        setError(null);
      } catch {
        setError("Impossible de charger l'arborescence.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const current = path[path.length - 1] ?? null;
  const currentKind = current?.kind;
  const currentId = current?.id;

  // Contenu d'un contenant : chargé à la volée la première fois qu'on y entre.
  useEffect(() => {
    if (currentKind !== "contenant" || currentId == null) return;
    if (contenuCache[currentId]) return;
    let cancelled = false;
    setLoadingContenu(true);
    void api<EquipmentListItem[]>(`/equipments/${currentId}/contenu`)
      .then((c) => {
        if (!cancelled) setContenuCache((m) => ({ ...m, [currentId]: c }));
      })
      .catch(() => {
        if (!cancelled) setContenuCache((m) => ({ ...m, [currentId]: [] }));
      })
      .finally(() => {
        if (!cancelled) setLoadingContenu(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentKind, currentId, contenuCache]);

  if (loading) {
    return <Squelette fiche />;
  }
  if (error) {
    return <p className="py-8 text-center text-sm text-danger-fg">{error}</p>;
  }

  // Contenu du niveau courant.
  let childEmplacements: Emplacement[] = [];
  let items: EquipmentListItem[] = [];
  if (current == null) {
    childEmplacements = emplacements.filter((e) => e.parent_id == null);
    items = racine.filter((e) => e.emplacement_id == null && e.contenant_id == null);
  } else if (current.kind === "emplacement") {
    childEmplacements = emplacements.filter((e) => e.parent_id === current.id);
    items = racine.filter((e) => e.emplacement_id === current.id);
  } else {
    items = contenuCache[current.id] ?? [];
  }

  function empCount(empId: number): number {
    const subEmp = emplacements.filter((e) => e.parent_id === empId).length;
    const subItems = racine.filter((e) => e.emplacement_id === empId).length;
    return subEmp + subItems;
  }

  const empty =
    childEmplacements.length === 0 &&
    items.length === 0 &&
    !(currentKind === "contenant" && loadingContenu);

  return (
    <div className="space-y-3">
      <Entete
        retour={{ to: "/gestion", label: "Gérer" }}
        titre="Rangement"
        action={
          canManage && (
            <LienBouton to="/emplacements" icon="edit">
              Gérer les lieux
            </LienBouton>
          )
        }
      />

      {/* Fil d'Ariane : remonter en tapant un segment. */}
      <nav className="flex items-center gap-1 overflow-x-auto whitespace-nowrap pb-1 text-sm">
        <button
          type="button"
          onClick={() => setPath([])}
          className={`flex h-11 flex-none items-center gap-1 rounded-lg px-2 ${
            current == null ? "font-semibold text-fg" : "text-fg-muted hover:bg-surface"
          }`}
        >
          <Icon name="home" className="text-base" />
          Rangement
        </button>
        {path.map((frame, i) => {
          const last = i === path.length - 1;
          return (
            <span key={`${frame.kind}-${frame.id}`} className="flex flex-none items-center">
              <Icon name="chevron_right" className="text-base text-fg-muted" />
              <button
                type="button"
                onClick={() => setPath((p) => p.slice(0, i + 1))}
                className={`flex h-11 items-center rounded-lg px-2 ${
                  last ? "font-semibold text-fg" : "text-fg-muted hover:bg-surface"
                }`}
              >
                {frame.nom}
              </button>
            </span>
          );
        })}
      </nav>

      {/* Contenant courant : accès direct à sa fiche. */}
      {current?.kind === "contenant" && (
        <Link
          to={`/inventaire/${current.id}`}
          className="flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
        >
          <Icon name="open_in_new" className="text-base" />
          Ouvrir la fiche de {current.nom}
        </Link>
      )}

      <ul className={childEmplacements.length === 0 ? "hidden" : "liste"}>
        {childEmplacements.map((emp) => (
          <LigneMateriel
            key={`emp-${emp.id}`}
            titre={emp.nom}
            icone={<Icon name="warehouse" className="text-xl" />}
            sous={<span>{elements(empCount(emp.id))}</span>}
            onOuvrir={() => setPath((p) => [...p, { kind: "emplacement", id: emp.id, nom: emp.nom }])}
            droite={<Icon name="chevron_right" className="pr-3 text-xl text-fg-muted" />}
          />
        ))}
      </ul>
      {items.length > 0 && (
        <ListeFiches
          items={items}
          lieu={false}
          onOuvrirFlight={(e) => setPath((p) => [...p, { kind: "contenant", id: e.id, nom: e.nom }])}
        />
      )}

      {currentKind === "contenant" && loadingContenu && (
        <Squelette />
      )}

      {empty && (
        <p className="py-8 text-center text-sm text-fg-muted">
          {current?.kind === "contenant" ? "Ce contenant est vide." : "Rien rangé ici."}
        </p>
      )}
    </div>
  );
}
