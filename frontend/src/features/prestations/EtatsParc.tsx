import { Icon } from "@/shared/Icon";

export function HorsLigne() {
  return (
    <p className="flex items-center gap-2 text-sm text-fg-muted">
      <Icon name="cloud_off" className="text-xl" />
      Ajout de matériel disponible en ligne.
    </p>
  );
}

export function ParcInjoignable({ onReessayer }: { onReessayer: () => unknown }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-fg-muted">
      Le parc n'a pas pu être chargé.
      <button
        type="button"
        onClick={() => onReessayer()}
        className="h-11 flex-none px-2 font-medium text-accent-fg"
      >
        Réessayer
      </button>
    </div>
  );
}
