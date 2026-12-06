/** Que faire d'un code absent de la prestation scanné en Sortie ?
 *
 *  Le serveur refuse (conflit) un `presta_check` dont le code n'existe pas dans le
 *  parc : on le détecte avant, pour ne rien mettre en file et prévenir tout de suite. */

export type VerdictCode =
  | { kind: "connu"; nom: string }
  | { kind: "inconnu" }
  /** Impossible de savoir (hors ligne, miroir jamais alimenté) : le serveur tranchera. */
  | { kind: "indetermine" };

export interface DepsCode {
  enLigne: () => boolean;
  /** Appel `by-barcode` : `null` si 404, rejette sur toute autre erreur (réseau…). */
  parCodeBarres: (code: string) => Promise<{ nom: string } | null>;
  /** Miroir local du parc. */
  dansMiroir: (code: string) => Promise<{ nom: string } | null>;
  tailleMiroir: () => Promise<number>;
}

export async function verifierCodeSortie(code: string, deps: DepsCode): Promise<VerdictCode> {
  if (deps.enLigne()) {
    try {
      const eq = await deps.parCodeBarres(code);
      return eq ? { kind: "connu", nom: eq.nom } : { kind: "inconnu" };
    } catch {
      // Réseau défaillant malgré `onLine` : repli sur le miroir.
    }
  }
  const local = await deps.dansMiroir(code);
  if (local) return { kind: "connu", nom: local.nom };
  return (await deps.tailleMiroir()) > 0 ? { kind: "inconnu" } : { kind: "indetermine" };
}

export function messageInconnu(code: string): string {
  return `« ${code} » : objet inconnu dans le parc, impossible de l'ajouter.`;
}
