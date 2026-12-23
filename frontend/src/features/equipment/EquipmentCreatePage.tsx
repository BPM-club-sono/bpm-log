import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import type { Modele, SerieCreee } from "@/lib/types";
import { useToast } from "@/shared/Toast";
import { Entete } from "@/shared/Entete";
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
      <Entete
        retour={
          modeleParam
            ? { to: `/modeles/${modeleParam}`, label: modele?.nom ?? "Modèle" }
            : { to: "/inventaire", label: "Parc" }
        }
        titre="Nouvel équipement"
      />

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
                    ? // Une série sans modèle est souvent louée : le filtre BPM la cacherait.
                      "/inventaire?fournisseur=tous"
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
