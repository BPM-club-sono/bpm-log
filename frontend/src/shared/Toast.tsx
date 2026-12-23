import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./Icon";

type ToastKind = "success" | "error" | "info";

interface ToastOptions {
  /** Bouton dans le toast, en général « Annuler ». Il reste alors 6 s au lieu de 3. */
  action?: { label: string; faire: () => void };
  /** Un nouveau toast de même clé remplace l'ancien au lieu de s'empiler. */
  cle?: string;
}

interface ToastItem extends ToastOptions {
  id: number;
  message: string;
  kind: ToastKind;
  /** En train de partir : encore là pour 160 ms, déjà intouchable. */
  sort?: boolean;
}

interface ToastApi {
  toast: (message: string, kind?: ToastKind, options?: ToastOptions) => void;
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

  const retirer = useCallback((id: number) => {
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, sort: true } : t)));
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 160);
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "info", options: ToastOptions = {}) => {
      const id = ++counter;
      setItems((prev) => [
        ...prev.filter((t) => !options.cle || t.cle !== options.cle),
        { id, message, kind, ...options },
      ]);
      setTimeout(() => retirer(id), options.action ? 6000 : 3000);
    },
    [retirer],
  );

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
            <span className="min-w-0 whitespace-pre-line">{t.message}</span>
            {t.action && (
              <button
                type="button"
                disabled={t.sort}
                onClick={() => {
                  t.action?.faire();
                  retirer(t.id);
                }}
                className="pointer-events-auto -my-2.5 -mr-2 h-11 flex-none rounded-lg px-2 font-semibold underline underline-offset-4"
              >
                {t.action.label}
              </button>
            )}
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
