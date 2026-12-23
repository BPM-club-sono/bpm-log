/** BPM est choisi d'office : une recherche doit dire ce qu'elle trouve ailleurs, sinon on
 *  croit que le matériel n'existe pas. */
export function AutresFournisseurs({ nb, onVoir }: { nb: number; onVoir: () => void }) {
  if (nb <= 0) return null;
  return (
    <button
      type="button"
      onClick={onVoir}
      className="min-h-11 py-2 text-sm font-medium text-accent-fg"
    >
      {nb} résultat{nb > 1 ? "s" : ""} chez un autre fournisseur. Tout voir
    </button>
  );
}
