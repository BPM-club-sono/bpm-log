import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./Icon";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  /** En train de partir : encore là pour 160 ms, déjà intouchable. */
  sort?: boolean;
}

interface ToastApi {
  toast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

// Un seul fond pour tous : l'icône porte la nuance.
const KIND_ICON: Record<ToastKind, string> = {
  success: "check_circle",
  error: "error",
  info: "info",
};

let counter = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, kind: ToastKind = "info") => {
    const id = ++counter;
    setItems((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setItems((prev) => prev.map((t) => (t.id === id ? { ...t, sort: true } : t)));
    }, 3000);
    setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, 3160);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="zone-toasts pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            data-sort={t.sort}
            className="toast flex min-h-12 max-w-sm items-center gap-3 rounded-xl bg-inverse px-4 py-2.5 text-sm font-medium text-inverse-on shadow-overlay"
          >
            <Icon name={KIND_ICON[t.kind]} className="text-xl" />
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé dans un ToastProvider.");
  return ctx;
}
