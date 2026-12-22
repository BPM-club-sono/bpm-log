import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import type { Modele, SerieCreee } from "@/lib/types";
import { useToast } from "@/shared/Toast";
import { Retour } from "@/shared/Retour";
import { EquipmentForm } from "./EquipmentForm";
import { Squelette } from "@/shared/Squelette";

export function EquipmentCreatePage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [params] = useSearchParams();
  const modeleParam = params.get("modele");
  // `?modele=<id>` (fiche modèle) : le formulaire s'ouvre avec ce modèle choisi.
  const [modele, setModele] = useState<Modele | null | undefined>(
    modeleParam ? undefined : null,
  );
  useEffect(() => {
    if (!modeleParam) return;
    api<Modele>(`/modeles/${modeleParam}`).then(setModele, () =>
      setModele(null),
    );
  }, [modeleParam]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Retour to={modeleParam ? `/modeles/${modeleParam}` : "/inventaire"} label={modeleParam ? "Modèle" : "Parc"} />
      </div>
      <h1 className="titre-ecran">Nouvel équipement</h1>

      {modele === undefined ? (
        <Squelette lignes={4} />
      ) : (
        <EquipmentForm
          modeleDefault={modele}
          externeDefault={params.get("externe") === "1"}
          onCreated={(res: SerieCreee) => {
            if (res.ids.length > 1) {
              toast(`${res.ids.length} équipements créés`, "success");
              // Depuis la fiche modèle on y revient ; sinon le Parc filtré sur le modèle.
              navigate(
                modeleParam && String(res.modele_id) === modeleParam
                  ? `/modeles/${modeleParam}`
                  : res.modele_id == null
                    ? "/inventaire"
                    : `/inventaire?modele=${res.modele_id}`,
              );
            } else {
              toast("Équipement créé", "success");
              navigate(`/inventaire/${res.ids[0]}`);
            }
          }}
        />
      )}
    </div>
  );
}
