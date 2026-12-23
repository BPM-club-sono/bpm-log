import { useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/AuthContext";
import { EquipmentForm } from "@/features/equipment/EquipmentForm";
import { Entete } from "@/shared/Entete";
import { Feuille } from "@/shared/Feuille";
import { Squelette } from "@/shared/Squelette";
import { AjoutMateriel } from "./AjoutMateriel";
import { usePrestation } from "./usePrestation";

/** Écran d'ajout : la recherche y a toute la place, la liste de la prestation ne bouge pas. */
export function AjoutPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const { detail, allocs, loading, error, load } = usePrestation(id);
  const [creation, setCreation] = useState<string | null>(null);
  // Garde le nom pendant que la feuille se referme.
  const [nom, setNom] = useState("");

  if (loading && !detail) return <Squelette fiche />;
  if (!detail) return <p className="py-8 text-center text-sm text-danger-fg">{error}</p>;

  const gere = user?.role === "Admin" || user?.role === "Staff";
  const refus = !gere
    ? "Il faut le rôle Staff pour ajouter du matériel."
    : detail.statut === "Terminee"
      ? "Prestation clôturée : rouvre-la pour ajouter du matériel."
      : null;

  return (
    <div className="space-y-3">
      <Entete
        retour={{ to: `/prestations/${id}`, label: detail.nom }}
        titre="Ajouter du matériel"
      />
      {refus ? (
        <p className="text-sm text-fg-muted">{refus}</p>
      ) : (
        <AjoutMateriel
          prestaId={id}
          allocs={allocs}
          onReload={load}
          onCreer={(n) => {
            setNom(n);
            setCreation(n);
          }}
        />
      )}
      <Feuille
        ouverte={creation !== null}
        titre="Nouvelle fiche"
        onFermer={() => setCreation(null)}
      >
        <p className="mb-3 text-sm text-fg-muted">
          Crée la fiche au parc et l'ajoute à la prestation.
        </p>
        <EquipmentForm
          externeDefault
          nomDefault={nom}
          prestaId={id}
          submitLabel="Créer et ajouter"
          onCreated={async () => {
            setCreation(null);
            await load();
          }}
        />
      </Feuille>
    </div>
  );
}
