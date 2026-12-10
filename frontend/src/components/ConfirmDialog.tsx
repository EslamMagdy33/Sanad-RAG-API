import { useEffect, useId, useRef } from "react";
import type { LucideIcon } from "lucide-react";

type ConfirmDialogProps = {
  open: boolean;
  icon: LucideIcon;
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** نافذة تأكيد بتصميم الموقع، بدون مكتبات خارجية */
export function ConfirmDialog({
  open,
  icon: Icon,
  title,
  text,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const textId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="confirm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId}>
        <span className={`confirm-icon ${danger ? "is-danger" : ""}`}>
          <Icon size={24} />
        </span>
        <h2 id={titleId} className="confirm-title">
          {title}
        </h2>
        <p id={textId} className="confirm-text">
          {text}
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-outline" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
