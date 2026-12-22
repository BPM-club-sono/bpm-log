import type { TypePrestation } from "@/lib/types";

/** Noms des deux pointages. Une prestation interne « reçoit » et « rend » le
 *  matériel, une externe le « sort » et le « retourne ». Une seule source : les
 *  onglets de la prestation et les raccourcis doivent porter le même mot. */
export function libellesPointage(type: TypePrestation) {
  return type === "Interne"
    ? {
        sortie: "Réception",
        retour: "Rendu",
        pointerSortie: "Pointer la réception",
        pointerRetour: "Pointer le rendu",
      }
    : {
        sortie: "Sortie",
        retour: "Retour",
        pointerSortie: "Pointer la sortie",
        pointerRetour: "Pointer le retour",
      };
}
