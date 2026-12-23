import { Icon } from "./Icon";

/** Une couleur a un seul sens dans toute l'app :
 *  danger = cassé, il faut agir · warning = bloqué ou immobilisé · info = prévu ou en
 *  route · success = bon ou terminé · direct = en cours maintenant · neutre = hors circuit. */
export type Ton = "danger" | "warning" | "info" | "success" | "direct" | "neutre";

const TON: Record<Ton, string> = {
  danger: "bg-danger-soft text-danger-fg",
  warning: "bg-warning-soft text-warning-fg",
  info: "bg-info-soft text-info-fg",
  success: "bg-success-soft text-success-fg",
  direct: "bg-accent text-accent-on",
  neutre: "bg-surface-muted text-fg-muted",
};

/** État court. L'icône double la couleur : elle seule ne suffit pas à tout le monde. */
export function Badge({ ton, icon, label }: { ton: Ton; icon?: string; label: string }) {
  return (
    <span
      className={`inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium ${TON[ton]}`}
    >
      {icon && <Icon name={icon} className="text-base" />}
      <span>{label}</span>
    </span>
  );
}
