import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { ScenePlan } from "./scenePlan";

type Moteur = typeof import("./moteur3d");

export type Structure =
  | { etat: "attente" }
  | { etat: "prete"; scene: ScenePlan; Vue3D: Moteur["Vue3D"]; perdue: () => void }
  | { etat: "absente"; raison: string; reessayer?: () => void };

function webglDisponible(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2");
  // Un navigateur ne garde qu'une poignée de contextes : celui-ci est rendu aussitôt.
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

/** La structure du plan et de quoi l'afficher, chargés ensemble. Un échec se dit et laisse
 *  l'écran de choix entier. `version` change à chaque dépôt. */
export function useStructure(presta: number, version: string, enLigne: boolean): Structure {
  const [essai, setEssai] = useState(0);
  const [structure, setStructure] = useState<Structure>({ etat: "attente" });
  const reessayer = useCallback(() => setEssai((n) => n + 1), []);
  // Déjà chargée, elle survit à une coupure ; sinon, le retour du réseau relance.
  const [chargee, setChargee] = useState<string | null>(null);
  const demandee = `${version} ${essai}`;
  const attendre = !enLigne && chargee !== demandee;

  useEffect(() => {
    if (attendre) return;
    if (!webglDisponible()) {
      setStructure({
        etat: "absente",
        raison:
          "Ce navigateur n'affiche pas la 3D (WebGL absent ou coupé). Tout le reste marche sans.",
      });
      return;
    }
    let perime = false;
    let fermer = () => {};
    const echouer = (raison: string) => setStructure({ etat: "absente", raison, reessayer });
    setStructure({ etat: "attente" });
    Promise.all([
      import("./moteur3d"),
      api<ArrayBuffer>(`/prestations/${presta}/plan/scene`, { binaire: true }),
    ])
      .then(async ([{ Vue3D, lireScene, liberer }, donnees]) => {
        const scene = await lireScene(donnees);
        if (perime) return liberer(scene);
        fermer = () => liberer(scene);
        setChargee(demandee);
        setStructure({
          etat: "prete",
          scene,
          Vue3D,
          perdue: () => echouer("L'affichage 3D s'est arrêté."),
        });
      })
      .catch((err) => {
        if (perime) return;
        echouer(err instanceof ApiError ? err.message : "La structure n'a pas pu se charger.");
      });
    return () => {
      perime = true;
      fermer();
    };
  }, [presta, demandee, attendre, reessayer]);

  return structure;
}
