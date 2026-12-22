import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animer } from "@/lib/mouvement";
import { Link } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { api } from "@/lib/api";
import { useDashboardMode } from "@/lib/dashboardMode";
import type {
  ActiviteItem,
  CategorieActivite,
  DashboardData,
  ParcStats,
  PrestationApercu,
} from "@/lib/types";
import { RaccourcisPointage } from "@/features/prestations/RaccourcisPointage";
import { Badge } from "@/shared/Badge";
import { Icon } from "@/shared/Icon";
import { LigneLien } from "@/shared/LigneLien";
import { Puce, Puces } from "@/shared/Puce";
import { formatPeriode, temporalite, type Temporalite } from "@/lib/prestationDate";
import { Squelette } from "@/shared/Squelette";

type Filtre = "tout" | CategorieActivite;

const filtres: { key: Filtre; label: string }[] = [
  { key: "tout", label: "Tout" },
  { key: "reparation", label: "Réparations" },
  { key: "scan", label: "Scans" },
  { key: "statut", label: "Statuts" },
];

const ACTIVITE_LIMIT = 10;

const ACTIVITE_ICON: Record<CategorieActivite, string> = {
  reparation: "build",
  scan: "swap_horiz",
  statut: "published_with_changes",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Temporalité d'une presta, avec repli sur `a_venir` (backend) quand elle n'a
// pas de date — un événement non daté n'a pas de position sur la timeline.
function tempoPresta(presta: {
  date_debut: string | null;
  date_fin: string | null;
  a_venir: boolean;
}): Exclude<Temporalite, null> {
  return (
    temporalite(presta.date_debut, presta.date_fin) ??
    (presta.a_venir ? "a_venir" : "en_cours")
  );
}

const TEMPO_BADGE = {
  en_cours: { ton: "direct", label: "En cours" },
  a_venir: { ton: "info", icon: "event", label: "À venir" },
  passee: { ton: "neutre", icon: "check", label: "Passée" },
} as const;

export function HomePage() {
  const { user } = useAuth();
  const prenom = user?.prenom ?? "";
  const mode = useDashboardMode(user?.role);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    api<DashboardData>("/dashboard")
      .then((d) => {
        if (active) setData(d);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-fg-muted">Bonjour {prenom}</p>
          <h1 className="titre-ecran">Tableau de bord</h1>
        </div>
        <Link
          to="/profil"
          className="appui inline-flex h-11 flex-none items-center gap-2 rounded-xl px-3 text-sm font-semibold text-accent-fg hover:bg-accent-soft"
        >
          <Icon name="person" className="text-xl" />
          Mon compte
        </Link>
      </header>

      {loading && !data && <Squelette lignes={4} />}

      {error && !data && (
        <p className="text-sm text-fg-muted">
          Tableau de bord indisponible hors-ligne.
        </p>
      )}

      {data && (
        <>
          {/* Mêmes blocs dans les deux vues : le réglage change ce qui vient d'abord. */}
          {mode === "evenementiel" ? (
            <>
              <PrestationsSection prestations={data.prestations} />
              <ATraiterSection parc={data.parc} />
              <SanteSection parc={data.parc} />
            </>
          ) : (
            <>
              <ATraiterSection parc={data.parc} />
              <SanteSection parc={data.parc} />
              <PrestationsSection prestations={data.prestations} />
            </>
          )}
          <ActiviteSection activite={data.activite} />
        </>
      )}
    </div>
  );
}

function PrestationsSection({ prestations }: { prestations: PrestationApercu[] }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="titre-section">Prestations</h2>
        <Link
          to="/prestations"
          className="-my-2 inline-flex h-11 items-center text-sm font-semibold text-accent-fg"
        >
          Tout voir
        </Link>
      </div>
      {prestations.length === 0 ? (
        <ul className="liste">
          <LigneLien to="/prestations" icon="event" label="Aucune prestation prévue" />
        </ul>
      ) : (
        prestations.map((p) => <PrestaCard key={p.id} presta={p} />)
      )}
    </section>
  );
}

function ATraiterSection({ parc }: { parc: ParcStats }) {
  return (
    <section className="space-y-3">
      <h2 className="titre-section">À traiter</h2>
      <ul className="liste">
        <LigneLien
          to="/pannes/liste"
          icon="build"
          label="Pannes ouvertes"
          value={parc.tickets_ouverts}
          alerte={parc.tickets_ouverts > 0 ? "danger" : undefined}
        />
        <LigneLien
          to="/pannes/liste?filtre=sans-responsable"
          icon="assignment_late"
          label="Pannes sans responsable"
          value={parc.tickets_non_assignes}
          alerte={parc.tickets_non_assignes > 0 ? "danger" : undefined}
        />
        <LigneLien
          to="/inventaire?etat=stock-bas"
          icon="category"
          label="Consommables bas"
          value={parc.consommables_sous_seuil}
          alerte={parc.consommables_sous_seuil > 0 ? "warning" : undefined}
        />
      </ul>
    </section>
  );
}

function SanteSection({ parc }: { parc: ParcStats }) {
  const parts = [
    { label: "En état", value: parc.fonctionnel, couleur: "bg-success" },
    { label: "En réparation", value: parc.en_reparation, couleur: "bg-warning" },
    { label: "En panne", value: parc.en_panne, couleur: "bg-danger" },
    { label: "Perdu", value: parc.perdu, couleur: "bg-line-strong" },
  ];
  return (
    <section className="space-y-3">
      <h2 className="titre-section">Santé du parc</h2>
      <div className="space-y-4 rounded-2xl bg-surface p-4 shadow-card">
        <p className="flex items-baseline gap-2">
          <span className="font-display text-4xl font-bold leading-none tabular-nums">
            {parc.pourcentage_sante} %
          </span>
          <span className="text-sm text-fg-muted">
            en état de marche, sur {parc.total_actif}
          </span>
        </p>
        <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-muted">
          {parts.map(
            (p) =>
              p.value > 0 && (
                <span key={p.label} className={p.couleur} style={{ flexGrow: p.value }} />
              ),
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {parts.map((p) => (
            <div key={p.label} className="flex items-center gap-2">
              <span aria-hidden className={`h-2.5 w-2.5 flex-none rounded-full ${p.couleur}`} />
              <dt className="flex-1 text-fg-muted">{p.label}</dt>
              <dd className="font-semibold tabular-nums">{p.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function ActiviteSection({ activite }: { activite: ActiviteItem[] }) {
  const [filtre, setFiltre] = useState<Filtre>("tout");

  const activiteFiltree = useMemo(() => {
    if (filtre === "tout") return activite;
    return activite.filter((a) => a.categorie === filtre);
  }, [activite, filtre]);

  return (
    <section className="space-y-3">
      <h2 className="titre-section">Activité récente</h2>
      <Puces label="Type d'activité">
        {filtres.map((f) => (
          <Puce key={f.key} active={filtre === f.key} onClick={() => setFiltre(f.key)}>
            {f.label}
          </Puce>
        ))}
      </Puces>

      {activiteFiltree.length === 0 ? (
        <p className="text-sm text-fg-muted">Aucune activité à afficher.</p>
      ) : (
        <div className="relative">
          <ol className="relative ml-1">
            {activiteFiltree.slice(0, ACTIVITE_LIMIT).map((item, i) => (
              <ActivityItem
                key={item.id}
                item={item}
                isFirst={i === 0}
                isLast={i === Math.min(activiteFiltree.length, ACTIVITE_LIMIT) - 1}
              />
            ))}
          </ol>
          {activiteFiltree.length > ACTIVITE_LIMIT && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-bg to-transparent" />
          )}
        </div>
      )}
    </section>
  );
}

function PrestaCard({ presta }: { presta: PrestationApercu }) {
  const periode = formatPeriode(presta.date_debut, presta.date_fin);
  const tempo = tempoPresta(presta);

  return (
    <article className="space-y-3 rounded-2xl bg-surface p-4 shadow-card">
      <Link to={`/prestations/${presta.id}`} className="block rounded-lg">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate font-semibold">{presta.nom}</span>
            <span className="block truncate text-sm text-fg-muted">
              {[
                presta.client_nom,
                periode,
                `${presta.nb_objets} objet${presta.nb_objets > 1 ? "s" : ""}`,
              ]
                .filter(Boolean)
                .join(", ")}
            </span>
          </span>
          <Badge {...TEMPO_BADGE[tempo]} />
        </span>
      </Link>

      {presta.qte_prevue > 0 && (
        <Jauge cle={`${presta.id}-sortie`} label="Préparé" fait={presta.qte_sortie} total={presta.qte_prevue} />
      )}
      {/* Le retour ne se montre qu'une fois la prestation commencée. */}
      {tempo !== "a_venir" && presta.qte_sortie > 0 && (
        <Jauge cle={`${presta.id}-retour`} label="Rendu" fait={presta.qte_retournee} total={presta.qte_sortie} />
      )}

      <RaccourcisPointage presta={presta} />
    </article>
  );
}

// Dernier remplissage montré, par jauge, pour la session.
const montre = new Map<string, number>();

/** Compte réel (« 30 sur 42 ») : plus parlant qu'un pourcentage devant un camion. */
function Jauge({
  cle,
  label,
  fait,
  total,
}: {
  cle: string;
  label: string;
  fait: number;
  total: number;
}) {
  const pct = Math.min(100, Math.max(0, (fait / total) * 100));
  const barre = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const avant = montre.get(cle);
    montre.set(cle, pct);
    if (avant === undefined || avant === pct) return;
    animer(barre.current, { transform: `translateX(${avant - 100}%)` }, 400);
  }, [cle, pct]);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-fg-muted">{label}</span>
        <span className="tabular-nums">
          {fait} sur {total}
        </span>
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
        <div
          ref={barre}
          className="h-full rounded-full bg-accent"
          style={{ transform: `translateX(${pct - 100}%)` }}
        />
      </div>
    </div>
  );
}

function ActivityItem({
  item,
  isFirst,
  isLast,
}: {
  item: ActiviteItem;
  isFirst: boolean;
  isLast: boolean;
}) {
  const icon = ACTIVITE_ICON[item.categorie];
  const to =
    item.ticket_id != null
      ? `/pannes/${item.ticket_id}`
      : item.equipment_id != null
        ? `/inventaire/${item.equipment_id}`
        : undefined;

  const sub = item.contexte
    ? `${item.equipment_nom_court ?? item.equipment_nom} · ${item.contexte}`
    : (item.equipment_nom_court ?? item.equipment_nom);

  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Icon name={icon} className="text-base text-fg-muted" />
          <span className="truncate">{item.titre}</span>
          {to && (
            <Icon
              name="chevron_right"
              className="flex-none text-sm text-fg-muted"
            />
          )}
        </p>
        <span className="flex-none text-xs text-fg-muted">
          {formatDateTime(item.date)}
        </span>
      </div>
      {sub && <p className="mt-0.5 truncate text-xs text-fg-muted">{sub}</p>}
    </>
  );

  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!isLast && (
        <span className="absolute left-[7px] top-4 h-full w-px bg-line" />
      )}
      <span className="relative z-10 mt-1 flex h-4 w-4 flex-none items-center justify-center">
        <span
          className={
            isFirst
              ? "h-3 w-3 rounded-full bg-accent"
              : "h-2.5 w-2.5 rounded-full border-2 border-line bg-bg"
          }
        />
      </span>
      {to ? (
        <Link to={to} className="min-w-0 flex-1 hover:underline">
          {content}
        </Link>
      ) : (
        <div className="min-w-0 flex-1">{content}</div>
      )}
    </li>
  );
}
