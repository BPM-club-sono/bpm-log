import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { AvancementTicket, TicketListItem } from "@/lib/types";
import { Badge, type Ton } from "@/shared/Badge";
import { Icon } from "@/shared/Icon";
import { Puce, Puces } from "@/shared/Puce";
import { Squelette } from "@/shared/Squelette";

const AVANCEMENT_META: Record<
  AvancementTicket,
  { label: string; ton: Ton; icon: string }
> = {
  A_faire: { label: "À faire", ton: "info", icon: "radio_button_unchecked" },
  En_cours: { label: "En cours", ton: "info", icon: "engineering" },
  En_attente_de_piece: {
    label: "En attente de pièce",
    ton: "warning",
    icon: "hourglass_empty",
  },
  Resolu: { label: "Résolu", ton: "success", icon: "task_alt" },
};

export function AvancementBadge({ avancement }: { avancement: AvancementTicket }) {
  return <Badge {...AVANCEMENT_META[avancement]} />;
}

// « sans-responsable » n'existe pas côté API : ce sont les ouvertes non assignées.
type Filtre = "ouvert" | "sans-responsable" | AvancementTicket | "tous";

const FILTRES: { value: Filtre; label: string }[] = [
  { value: "ouvert", label: "Ouvertes" },
  { value: "sans-responsable", label: "Sans responsable" },
  { value: "A_faire", label: "À faire" },
  { value: "En_cours", label: "En cours" },
  { value: "En_attente_de_piece", label: "En attente" },
  { value: "Resolu", label: "Résolues" },
  { value: "tous", label: "Toutes" },
];

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function membreNom(m: { prenom: string | null; nom: string | null } | null): string {
  if (!m) return "—";
  return [m.prenom, m.nom].filter(Boolean).join(" ") || "—";
}

export function PannesListPage() {
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  // Filtre dans l'URL : l'accueil ouvre directement les pannes sans responsable.
  const [params, setParams] = useSearchParams();
  const demande = params.get("filtre");
  const filtre = FILTRES.find((f) => f.value === demande)?.value ?? "ouvert";
  const statut = filtre === "sans-responsable" ? "ouvert" : filtre;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await api<TicketListItem[]>(
          `/tickets?statut=${encodeURIComponent(statut)}`,
        );
        if (active) setTickets(data);
      } catch (err) {
        if (active)
          setError(
            err instanceof ApiError
              ? "Impossible de charger les pannes."
              : "Erreur réseau. Réessaie.",
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [statut]);

  const visibles =
    filtre === "sans-responsable" ? tickets.filter((t) => !t.assigne) : tickets;

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="titre-ecran">Pannes</h1>
          <p className="text-sm text-fg-muted">
            {loading && tickets.length === 0
              ? "\u00a0"
              : `${visibles.length} ticket${visibles.length > 1 ? "s" : ""}`}
          </p>
        </div>
        <Link
          to="/pannes"
          className="appui inline-flex h-11 flex-none items-center gap-1 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-on hover:bg-accent-hover"
        >
          <Icon name="add" className="text-xl" />
          Déclarer une panne
        </Link>
      </header>

      <Puces label="Avancement">
        {FILTRES.map((f) => (
          <Puce
            key={f.value}
            active={filtre === f.value}
            onClick={() =>
              setParams(f.value === "ouvert" ? {} : { filtre: f.value }, { replace: true })
            }
          >
            {f.label}
          </Puce>
        ))}
      </Puces>

      {loading && tickets.length === 0 && (
        <Squelette />
      )}

      {error && !loading && (
        <p className="py-8 text-center text-sm text-danger-fg">{error}</p>
      )}

      {!loading && !error && visibles.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-12 text-fg-muted">
          <Icon name="build" className="text-4xl" />
          <p className="text-sm">Aucune panne dans cette vue.</p>
        </div>
      )}

      {!error && visibles.length > 0 && (
        <ul className="rafraichit liste" aria-busy={loading}>
          {visibles.map((t) => (
            <li key={t.id}>
              <Link
                to={`/pannes/${t.id}`}
                className="ligne flex-col !items-stretch !gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold">{t.equipment_nom_court ?? t.equipment_nom}</p>
                  <AvancementBadge avancement={t.avancement} />
                </div>
                <p className="font-mono text-xs text-fg-muted">
                  {t.equipment_barcode}
                </p>
                {t.description_panne && (
                  <p className="line-clamp-2 text-sm text-fg-muted">
                    {t.description_panne}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="event" className="text-sm" />
                    {formatDate(t.date_declaration)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Icon name="person" className="text-sm" />
                    {membreNom(t.declarant)}
                  </span>
                  {t.assigne && (
                    <span className="inline-flex items-center gap-1">
                      <Icon name="engineering" className="text-sm" />
                      {membreNom(t.assigne)}
                    </span>
                  )}
                  {t.nb_photos > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Icon name="photo_camera" className="text-sm" />
                      {t.nb_photos}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
