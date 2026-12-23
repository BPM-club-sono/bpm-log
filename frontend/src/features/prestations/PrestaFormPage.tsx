import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { useEnLigne } from "@/lib/useEnLigne";
import type { Prestation, PrestationDetail, TypePrestation } from "@/lib/types";
import { Button } from "@/shared/Button";
import { Champ, CHAMP, Choix } from "@/shared/Champ";
import { Entete } from "@/shared/Entete";
import { Icon } from "@/shared/Icon";
import { Squelette } from "@/shared/Squelette";
import { useToast } from "@/shared/Toast";
import { usePrestation } from "./usePrestation";

export function PrestaCreatePage() {
  return <Formulaire />;
}

export function PrestaEditPage() {
  const id = Number(useParams().id);
  const { detail, loading, error } = usePrestation(id);
  if (loading && !detail) return <Squelette fiche />;
  if (!detail) return <p className="py-8 text-center text-sm text-danger-fg">{error}</p>;
  return <Formulaire key={detail.id} presta={detail} />;
}

/** Créer ou modifier : le même écran, les mêmes champs. */
function Formulaire({ presta }: { presta?: PrestationDetail }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const enLigne = useEnLigne();
  const [nom, setNom] = useState(presta?.nom ?? "");
  const [client, setClient] = useState(presta?.client_nom ?? "");
  const [debut, setDebut] = useState(presta?.date_debut ?? "");
  const [fin, setFin] = useState(presta?.date_fin ?? "");
  const [type, setType] = useState<TypePrestation>(presta?.type ?? "Interne");
  const [envoi, setEnvoi] = useState<"enregistre" | "supprime" | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const periodeInvalide = debut !== "" && fin !== "" && fin < debut;
  const parent = presta
    ? { to: `/prestations/${presta.id}`, label: presta.nom }
    : { to: "/prestations", label: "Prestations" };

  if (user?.role !== "Admin" && user?.role !== "Staff") {
    return (
      <div className="space-y-4">
        <Entete retour={parent} titre={presta ? "Modifier la prestation" : "Nouvelle prestation"} />
        <p className="text-sm text-fg-muted">Il faut le rôle Staff pour gérer les prestations.</p>
      </div>
    );
  }

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setEnvoi("enregistre");
    setErreur(null);
    try {
      const { id } = await api<Prestation>(presta ? `/prestations/${presta.id}` : "/prestations", {
        method: presta ? "PATCH" : "POST",
        body: {
          nom: nom.trim(),
          type,
          client_nom: client.trim() || null,
          date_debut: debut || null,
          date_fin: fin || null,
        },
      });
      toast(presta ? "Prestation enregistrée." : "Prestation créée.", "success");
      navigate(`/prestations/${id}`, { replace: true, state: { sens: presta ? "arriere" : "avant" } });
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : "Erreur réseau. Réessaie.");
      setEnvoi(null);
    }
  }

  async function supprimer() {
    if (!presta) return;
    const n = presta.allocations.length;
    const dehors = presta.allocations.some((a) => a.quantite_sortie > a.quantite_retournee);
    const message =
      `Supprimer « ${presta.nom} » ? C'est définitif.\n\n` +
      (n > 0 ? "La liste du matériel et son pointage seront perdus. Le matériel reste au parc." : "") +
      (dehors ? "\n\nAttention : du matériel est encore sorti." : "");
    if (!window.confirm(message.trim())) return;
    setEnvoi("supprime");
    try {
      await api(`/prestations/${presta.id}`, { method: "DELETE" });
      await db.presta_snapshots.delete(presta.id).catch(() => {});
      toast("Prestation supprimée.", "success");
      navigate("/prestations", { replace: true, state: { sens: "arriere" } });
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : "Suppression impossible. Réessaie.");
      setEnvoi(null);
    }
  }

  return (
    <div className="space-y-6">
      <Entete retour={parent} titre={presta ? "Modifier la prestation" : "Nouvelle prestation"} />
      <form onSubmit={enregistrer} className="space-y-4">
        <Champ label="Nom">
          <input
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            placeholder="Gala de fin d'année"
            className={CHAMP}
          />
        </Champ>
        <Champ label="Client" facultatif>
          <input
            value={client}
            onChange={(e) => setClient(e.target.value)}
            placeholder="BDE, association…"
            className={CHAMP}
          />
        </Champ>
        <div className="flex gap-3">
          <Champ label="Début">
            <input
              type="date"
              value={debut}
              onChange={(e) => setDebut(e.target.value)}
              className={CHAMP}
            />
          </Champ>
          <Champ label="Fin">
            <input
              type="date"
              value={fin}
              min={debut || undefined}
              onChange={(e) => setFin(e.target.value)}
              className={CHAMP}
            />
          </Champ>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Type</p>
          <Choix
            label="Type"
            options={[
              { value: "Interne", label: "Interne" },
              { value: "Externe", label: "Externe" },
            ]}
            valeur={type}
            onChange={setType}
          />
        </div>
        {(periodeInvalide || erreur || !enLigne) && (
          <p
            role="alert"
            className={`flex items-start gap-1.5 text-sm ${enLigne ? "text-danger-fg" : "text-fg-muted"}`}
          >
            <Icon name={enLigne ? "error" : "cloud_off"} className="flex-none text-xl" />
            {periodeInvalide
              ? "La fin doit être après le début."
              : (erreur ?? "Il faut du réseau pour enregistrer.")}
          </p>
        )}
        <Button
          type="submit"
          className="w-full"
          disabled={!nom.trim() || periodeInvalide || !enLigne || envoi !== null}
          loading={envoi === "enregistre"}
        >
          {presta ? "Enregistrer" : "Créer la prestation"}
        </Button>
      </form>
      {presta && (
        <Button
          variant="ghost"
          className="w-full text-danger-fg"
          onClick={() => void supprimer()}
          disabled={!enLigne || envoi !== null}
          loading={envoi === "supprime"}
        >
          <Icon name="delete" className="text-xl" />
          Supprimer la prestation
        </Button>
      )}
    </div>
  );
}
