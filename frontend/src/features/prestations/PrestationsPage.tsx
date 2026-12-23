import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { Prestation } from "@/lib/types";
import { useAuth } from "@/app/AuthContext";
import { Icon } from "@/shared/Icon";
import { formatPeriode } from "@/lib/prestationDate";
import { Badge } from "@/shared/Badge";
import { LienBouton } from "@/shared/LienBouton";
import { Puce, Puces } from "@/shared/Puce";
import { STATUT_BADGE } from "./statut";
import { Squelette } from "@/shared/Squelette";

// Tri chronologique : datées d'abord (plus proche en premier), sans date à la fin.
function compareParDate(a: Prestation, b: Prestation): number {
  if (a.date_debut && b.date_debut) {
    if (a.date_debut !== b.date_debut)
      return a.date_debut < b.date_debut ? -1 : 1;
    return a.id - b.id;
  }
  if (a.date_debut) return -1;
  if (b.date_debut) return 1;
  return a.id - b.id;
}

export function PrestationsPage() {
  const { user } = useAuth();
  const canCreate = user?.role === "Admin" || user?.role === "Staff";
  const [prestations, setPrestations] = useState<Prestation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [terminees, setTerminees] = useState(false);
  // Tri côté client : garantit l'ordre chronologique même sur la liste en cache.
  const triees = useMemo(
    () =>
      prestations
        .filter((p) => (p.statut === "Terminee") === terminees)
        .sort((a, b) => (terminees ? -1 : 1) * compareParDate(a, b)),
    [prestations, terminees],
  );

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setPrestations(await api<Prestation[]>("/prestations"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? "Impossible de charger les prestations."
          : "Erreur réseau.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="titre-ecran">Prestations</h1>
          <p className="text-sm text-fg-muted">
            {triees.length} prestation{triees.length > 1 ? "s" : ""}
          </p>
        </div>
        {canCreate && (
          <LienBouton to="/prestations/nouvelle" icon="add" variant="primary">
            Nouvelle
          </LienBouton>
        )}
      </header>

      <Puces label="Période">
        <Puce active={!terminees} onClick={() => setTerminees(false)}>
          En cours et à venir
        </Puce>
        <Puce active={terminees} onClick={() => setTerminees(true)}>
          Terminées
        </Puce>
      </Puces>

      {loading && prestations.length === 0 && <Squelette />}
      {error && !loading && (
        <p className="py-8 text-center text-sm text-danger-fg">{error}</p>
      )}

      {!loading && !error && triees.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="event" className="text-4xl" />
          <p className="text-sm">{terminees ? "Aucune prestation terminée." : "Aucune prestation prévue."}</p>
        </div>
      )}

      {triees.length > 0 && (
        <ul className="liste">
          {triees.map((p) => {
            const periode = formatPeriode(p.date_debut, p.date_fin);
            return (
              <li key={p.id}>
                <Link
                  to={`/prestations/${p.id}`}
                  className="ligne justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.nom}</p>
                    <p className="truncate text-sm text-fg-muted">
                      {[p.client_nom ?? p.type, periode].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <Badge {...STATUT_BADGE[p.statut]} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
