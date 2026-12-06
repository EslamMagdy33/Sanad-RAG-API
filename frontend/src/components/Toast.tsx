import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, XCircle } from "lucide-react";

type ToastKind = "success" | "error";
type ToastItem = { id: number; kind: ToastKind; text: string };
type ToastValue = { success: (text: string) => void; error: (text: string) => void };

const DURATION_MS = 3500;
const MAX_VISIBLE = 3;

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const push = useCallback((kind: ToastKind, text: string) => {
    const id = nextId.current++;
    setItems((prev) => [...prev.slice(-(MAX_VISIBLE - 1)), { id, kind, text }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, DURATION_MS);
  }, []);

  const value = useMemo<ToastValue>(
    () => ({
      success: (text: string) => push("success", text),
      error: (text: string) => push("error", text),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((item) => {
          const Icon = item.kind === "success" ? Check : XCircle;
          return (
            <div key={item.id} className={`toast toast-${item.kind}`} role="status">
              <span className="toast-icon">
                <Icon size={16} />
              </span>
              <span>{item.text}</span>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast لازم يتستخدم جوا ToastProvider");
  return ctx;
}
