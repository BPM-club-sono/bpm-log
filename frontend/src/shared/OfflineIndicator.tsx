import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSync } from "@/lib/useSync";
import { Icon } from "./Icon";

export function OfflineIndicator() {
  const [online, setOnline] = useState(navigator.onLine);
  const { pending, syncing, conflicts } = useSync();

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (conflicts > 0) {
    return (
      <Link
        to="/conflits"
        className="flex min-h-11 items-center justify-center gap-2 bg-danger-soft px-4 py-2 text-sm font-medium text-danger-fg -outline-offset-2"
      >
        <Icon name="error" className="text-xl" />
        {conflicts} action{conflicts > 1 ? "s" : ""} refusée{conflicts > 1 ? "s" : ""}
        <span className="underline underline-offset-4">Vérifier</span>
      </Link>
    );
  }

  if (!online) {
    return (
      <div className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning-fg">
        <Icon name="cloud_off" className="text-xl" />
        Hors ligne — {pending > 0 ? `${pending} en attente` : "modifications synchronisées plus tard"}
      </div>
    );
  }

  if (pending > 0 || syncing) {
    return (
      <div className="flex items-center justify-center gap-2 bg-surface-muted px-4 py-2 text-sm font-medium text-fg-muted">
        <Icon
          name="sync"
          className={`text-xl ${syncing ? "animate-spin" : ""}`}
        />
        {syncing ? "Synchronisation…" : `${pending} en attente de synchro`}
      </div>
    );
  }

  return null;
}

