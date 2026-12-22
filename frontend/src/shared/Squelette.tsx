/** Attente d'une liste, ou d'une fiche (`fiche` : titre en plus). Invisible pendant 150 ms
 *  (en CSS) : une réponse rapide ne fait rien clignoter. */
export function Squelette({
  lignes = 6,
  vignette = false,
  fiche = false,
}: {
  lignes?: number;
  vignette?: boolean;
  fiche?: boolean;
}) {
  return (
    <div role="status" className="squelette space-y-4">
      <span className="sr-only">Chargement…</span>
      {fiche && (
        <div aria-hidden className="space-y-3 pt-9">
          <div className="h-7 w-2/3 rounded-lg bg-surface-muted" />
          <div className="h-4 w-1/3 rounded bg-surface-muted" />
        </div>
      )}
      <div aria-hidden className="liste">
        {Array.from({ length: lignes }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            {vignette && <div className="h-14 w-14 flex-none rounded-lg bg-surface-muted" />}
            <div className="flex-1 space-y-2 py-1">
              <div className="h-4 w-3/5 rounded bg-surface-muted" />
              <div className="h-3 w-2/5 rounded bg-surface-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
