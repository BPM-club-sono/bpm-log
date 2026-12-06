export const NOM_COURT_MAX = 24;

/** Champ « Nom court » facultatif (listes sur téléphone), 24 caractères max avec compteur. */
export function NomCourtField({
  value,
  onChange,
  hint,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Précision sous le champ (ex. numérotation en série). */
  hint?: string;
  className: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between text-xs font-medium text-fg-muted">
        <span>
          Nom court <span className="font-normal">(facultatif)</span>
        </span>
        <span className="font-normal tabular-nums" data-testid="nom-court-compteur">
          {value.length}/{NOM_COURT_MAX}
        </span>
      </span>
      <input
        value={value}
        maxLength={NOM_COURT_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Affiché dans les listes"
        data-testid="champ-nom-court"
        className={className}
      />
      {hint && <span className="block text-xs text-fg-muted">{hint}</span>}
    </label>
  );
}
