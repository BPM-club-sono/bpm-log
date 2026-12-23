import type { SaisieQuantite } from "@/lib/quantite";
import { Field } from "@/shared/Field";

const inputCls =
  "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-base focus:border-accent-fg";

/** Case à cocher du formulaire, avec ce qu'elle change. */
export function CaseOption({
  label,
  aide,
  checked,
  onChange,
}: {
  label: string;
  aide?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 flex-none accent-accent"
      />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {aide && <span className="block text-xs text-fg-muted">{aide}</span>}
      </span>
    </label>
  );
}

export function QuantiteFields({
  value,
  onChange,
  avecDepart,
}: {
  value: SaisieQuantite;
  onChange: (v: SaisieQuantite) => void;
  /** Quantité de départ : seulement quand le comptage commence. Ensuite, on compte. */
  avecDepart: boolean;
}) {
  const champ = (cle: keyof SaisieQuantite) => ({
    value: value[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      onChange({ ...value, [cle]: e.target.value }),
    className: inputCls,
  });
  const entier = { type: "number", min: 0, inputMode: "numeric" } as const;
  return (
    <div className="grid grid-cols-2 gap-3 border-l-2 border-line pl-3">
      {avecDepart && (
        <Field label="Combien maintenant">
          <input {...entier} placeholder="0" {...champ("depart")} />
        </Field>
      )}
      <Field label="Unité (facultatif)">
        <input maxLength={40} placeholder="câbles, rouleaux…" {...champ("unite")} />
      </Field>
      <Field label="Nombre attendu (facultatif)">
        <input {...entier} {...champ("attendue")} />
      </Field>
      <Field label="Alerter à (facultatif)">
        <input {...entier} {...champ("seuil")} />
      </Field>
    </div>
  );
}
