import type { StatutEquipment } from "@/lib/types";
import { Badge, type Ton } from "./Badge";

const STATUS_META: Record<StatutEquipment, { label: string; ton: Ton; icon: string }> = {
  Fonctionnel: { label: "Fonctionnel", ton: "success", icon: "check_circle" },
  En_Panne: { label: "En panne", ton: "danger", icon: "error" },
  En_Reparation: { label: "En réparation", ton: "warning", icon: "build" },
  Perdu: { label: "Perdu", ton: "neutre", icon: "location_off" },
  Reforme: { label: "Réformé", ton: "neutre", icon: "archive" },
};

export function StatusBadge({ statut }: { statut: StatutEquipment }) {
  return <Badge {...STATUS_META[statut]} />;
}
