import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSync } from "@/lib/useSync";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { useDepuis } from "./usePresence";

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

  const envoiLong = useDepuis(online && pending > 0, 1000);

  // Ce qui a attendu le réseau est confirmé une fois parti ; un envoi immédiat reste muet.
  const { toast } = useToast();
  const attente = useRef(0);
  useEffect(() => {
    // Un refus se règle dans le bandeau rouge : pas de « envoyées » par-dessus.
    if (conflicts > 0) {
      attente.current = 0;
      return;
    }
    if (pending > 0 && (!online || envoiLong)) attente.current = Math.max(attente.current, pending);
    if (pending > 0 || attente.current === 0) return;
    const n = attente.current;
    attente.current = 0;
    toast(n > 1 ? `${n} actions envoyées.` : "Action envoyée.", "success");
  }, [online, pending, conflicts, envoiLong, toast]);

  if (conflicts > 0) {
    return (
      <Link
        to="/conflits"
        className="bandeau flex min-h-11 items-center justify-center gap-2 bg-danger-soft px-4 py-2 text-sm font-medium text-danger-fg -outline-offset-2"
      >
        <Icon name="error" className="text-xl" />
        {conflicts} action{conflicts > 1 ? "s" : ""} refusée{conflicts > 1 ? "s" : ""}
        <span className="underline underline-offset-4">Vérifier</span>
      </Link>
    );
  }

  if (!online) {
    return (
      <div className="bandeau flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning-fg">
        <Icon name="cloud_off" className="text-xl" />
        Hors ligne — {pending > 0 ? `${pending} en attente` : "modifications synchronisées plus tard"}
      </div>
    );
  }

  if (envoiLong) {
    return (
      <div className="bandeau flex items-center justify-center gap-2 bg-surface-muted px-4 py-2 text-sm font-medium text-fg-muted">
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

