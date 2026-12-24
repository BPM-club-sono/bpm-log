import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { formatNombre, formatPrix } from "@/features/specs/format";
import { api, ApiError } from "@/lib/api";
import { formatPeriode } from "@/lib/prestationDate";
import type { Allocation, PrestationDetail } from "@/lib/types";
import { useOrdinateur } from "@/lib/useOrdinateur";
import { Badge } from "@/shared/Badge";
import { Button } from "@/shared/Button";
import { Entete } from "@/shared/Entete";
import { Icon } from "@/shared/Icon";
import { LienBouton } from "@/shared/LienBouton";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { ClotureView } from "./ClotureView";
import { etapeSuivante, resumesEtapes, type Etape } from "./etapes";
import { LocationsRendues } from "./LocationsRendues";
import { MaterielView } from "./MaterielView";
import { libellesPointage } from "./pointageLibelles";
import { PointageView } from "./PointageView";
import { STATUT_BADGE } from "./statut";
import { TotauxCard } from "./TotauxCard";
import { usePrestation } from "./usePrestation";

/** Un écran par tâche. `?mode=` : les raccourcis de l'accueil et du scanner y mènent
 *  directement. Sans lui, la page est le sommaire de la prestation. */
const ECRANS = ["materiel", "sortie", "retour", "cloture", "totaux"] as const;
type Ecran = (typeof ECRANS)[number];

export function PrestationDetailPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const { toast } = useToast();
  const ordinateur = useOrdinateur();
  const presta = usePrestation(id);
  const { detail, allocs, load, oublierScan } = presta;
  const [params, setParams] = useSearchParams();
  const ecran = ECRANS.find((e) => e === params.get("mode")) ?? null;
  const [rouvre, setRouvre] = useState(false);

  // Le résultat du dernier scan ne suit pas d'un écran à l'autre.
  useEffect(() => oublierScan(), [ecran, oublierScan]);

  const rouvrir = useCallback(async () => {
    setRouvre(true);
    try {
      await api(`/prestations/${id}/reouverture`, { method: "POST" });
      await load();
      setParams({}, { replace: true });
      toast("Prestation rouverte.", "success");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Réouverture impossible.", "error");
    } finally {
      setRouvre(false);
    }
  }, [id, load, setParams, toast]);

  if (presta.loading && detail?.id !== id) return <Squelette fiche />;
  if (!detail) {
    return (
      <div className="space-y-4">
        <Entete retour={{ to: "/prestations", label: "Prestations" }} titre="Prestation" />
        <p className="text-sm text-danger-fg">{presta.error}</p>
      </div>
    );
  }

  const terminee = detail.statut === "Terminee";
  // Gérer demande le rôle et le réseau ; pointer, ni l'un ni l'autre.
  const peutGerer = (user?.role === "Admin" || user?.role === "Staff") && !presta.offline;
  const modifiable = peutGerer && !terminee;
  const libelles = libellesPointage(detail.type);

  const erreur = presta.error && (
    <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger-fg">
      {presta.error}
    </p>
  );
  const boutonRouvrir = peutGerer && terminee && (
    <Button variant="ghost" className="w-full" onClick={() => void rouvrir()} loading={rouvre}>
      Rouvrir la prestation
    </Button>
  );

  if (ecran) {
    const titres: Record<Ecran, string> = {
      materiel: modifiable ? "Préparer la liste" : "Matériel",
      sortie: libelles.pointerSortie,
      retour: libelles.pointerRetour,
      cloture: terminee ? "Bilan" : "Clôturer",
      totaux: "Poids et prix",
    };
    return (
      <div className="space-y-4">
        <Entete
          retour={{ to: `/prestations/${id}`, label: detail.nom }}
          titre={titres[ecran]}
          action={
            ecran === "materiel" &&
            modifiable && (
              <LienBouton
                to={`/prestations/${id}/ajouter`}
                icon="add"
                variant="primary"
                label="Ajouter du matériel"
              />
            )
          }
        >
          {ecran === "materiel" && (
            <p className="text-sm text-fg-muted">
              {resumesEtapes(allocs, detail.type, true).materiel}
            </p>
          )}
        </Entete>
        {erreur}
        {ecran === "materiel" && (
          <MaterielView detail={detail} allocs={allocs} editable={modifiable} onReload={load} />
        )}
        {(ecran === "sortie" || ecran === "retour") && (
          <PointageView
            key={ecran}
            sens={ecran}
            prestaType={detail.type}
            allocations={allocs}
            onDelta={(a, d) => presta.applyDelta(a, ecran, d)}
            onScan={(b) => void presta.handleScan(b, ecran)}
            retourScan={presta.retourScan}
          />
        )}
        {ecran === "cloture" && (
          <>
            <ClotureView
              prestaId={id}
              statut={detail.statut}
              allocs={allocs}
              canManage={peutGerer}
              onClosed={load}
              onError={presta.setError}
              toast={toast}
            />
            {boutonRouvrir}
          </>
        )}
        {ecran === "totaux" && <TotauxCard totaux={detail.totaux} />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Entete retour={{ to: "/prestations", label: "Prestations" }} titre={detail.nom}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-muted">
          <Badge {...STATUT_BADGE[detail.statut]} />
          <span>
            {[detail.client_nom ?? detail.type, formatPeriode(detail.date_debut, detail.date_fin)]
              .filter(Boolean)
              .join(", ")}
          </span>
          {presta.offline && (
            <span className="inline-flex items-center gap-1">
              <Icon name="cloud_off" className="text-base" />
              Copie hors ligne
            </span>
          )}
        </div>
      </Entete>
      {erreur}
      <Etapes detail={detail} allocs={allocs} modifiable={modifiable} />
      {boutonRouvrir}
      {peutGerer && terminee && <LocationsRendues prestaId={id} onDone={load} />}
      <section className="space-y-2">
        <h2 className="titre-section">Infos</h2>
        <ul className="liste">
          {ordinateur && !presta.offline && (
            <Rangee
              to={`/prestations/${id}/plan`}
              icon="account_tree"
              label="Plan Vectorworks"
              hint="Comparer un plan MVR au Parc"
            />
          )}
          {peutGerer && (
            <Rangee
              to={`/prestations/${id}/modifier`}
              icon="edit"
              label="Nom, client et dates"
              hint={formatPeriode(detail.date_debut, detail.date_fin) ?? "Sans date"}
            />
          )}
          <Rangee
            to="?mode=totaux"
            icon="euro"
            label="Poids et prix"
            hint={
              detail.totaux
                ? `${formatNombre(detail.totaux.poids_total, "kg")}, ${formatPrix(detail.totaux.prix_total)}`
                : undefined
            }
          />
        </ul>
      </section>
    </div>
  );
}

/** Les quatre temps d'une prestation, tous ouvrables dans n'importe quel ordre : sur le
 *  terrain on ajoute encore pendant la sortie. Seul le prochain est signalé. */
function Etapes({
  detail,
  allocs,
  modifiable,
}: {
  detail: PrestationDetail;
  allocs: Allocation[];
  modifiable: boolean;
}) {
  const terminee = detail.statut === "Terminee";
  const libelles = libellesPointage(detail.type);
  const resumes = resumesEtapes(allocs, detail.type, terminee);
  const suivante = terminee ? null : etapeSuivante(allocs, detail.type);
  const etapes: { cle: Etape; icon: string; label: string }[] = [
    {
      cle: "materiel",
      icon: "inventory_2",
      label: modifiable ? "Préparer la liste" : "Voir le matériel",
    },
    { cle: "sortie", icon: "local_shipping", label: libelles.pointerSortie },
    { cle: "retour", icon: "subdirectory_arrow_right", label: libelles.pointerRetour },
    { cle: "cloture", icon: "task_alt", label: terminee ? "Voir le bilan" : "Clôturer" },
  ];
  return (
    <ul className="liste" aria-label="Étapes">
      {etapes.map(({ cle, icon, label }) => (
        <Rangee
          key={cle}
          to={`?mode=${cle}`}
          icon={icon}
          label={label}
          hint={resumes[cle]}
          badge={suivante === cle && <Badge ton="info" label="À faire" />}
        />
      ))}
    </ul>
  );
}

function Rangee({
  to,
  icon,
  label,
  hint,
  badge,
}: {
  to: string;
  icon: string;
  label: string;
  hint?: string;
  badge?: ReactNode;
}) {
  return (
    <li>
      <Link to={to} className="ligne min-h-16">
        <Icon name={icon} className={`text-xl ${badge ? "text-accent-fg" : "text-fg-muted"}`} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{label}</span>
          {hint && <span className="block text-sm text-fg-muted">{hint}</span>}
        </span>
        {badge}
        <Icon name="chevron_right" className="text-xl text-fg-muted" />
      </Link>
    </li>
  );
}
