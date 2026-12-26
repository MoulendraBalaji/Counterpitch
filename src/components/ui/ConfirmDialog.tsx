import { useEffect, useId, useRef, type ReactElement } from "react";
import { Button } from "./Button";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  state?: ComponentState;
  loading?: boolean;
  error?: boolean;
  success?: boolean;
  /** Renders the dialog surface inline (for the component preview). */
  inline?: boolean;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm = () => {},
  onCancel = () => {},
  state,
  loading = false,
  error = false,
  success = false,
  inline = false,
}: ConfirmDialogProps): ReactElement | null {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const derived: ComponentState = loading ? "loading"
    : success ? "success"
    : error ? "error"
    : "default";
  const effective = resolveState(state, derived);

  useEffect(() => {
    if (!open || inline) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onCancel();
        return;
      }
      if (ev.key !== "Tab" || !dialogRef.current) return;
      const buttons = Array.from(dialogRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last?.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [open, inline, onCancel]);

  if (!open) return null;

  const surface = (
    <div
      className="dialog"
      ref={dialogRef}
      role="dialog"
      aria-modal={inline ? undefined : true}
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-state={effective}
      aria-busy={effective === "loading" || undefined}
    >
        <h2 id={titleId}>
          {title}
          {effective === "success" ? <Tick /> : null}
        </h2>
        <p className="ui-note" id={descId}>{description}</p>
        <div className="dialog-actions">
          <Button
            ref={cancelRef}
            variant="ghost"
            label={cancelLabel}
            state={effective === "disabled" || effective === "loading" ? effective : undefined}
            disabled={effective === "loading" || effective === "disabled"}
            onClick={onCancel}
          />
          <Button
            variant={effective === "error" ? "danger" : "primary"}
            label={confirmLabel}
            state={effective === "default" ? undefined : effective}
            loading={loading}
            success={success}
            error={error}
            disabled={effective === "disabled"}
            onClick={onConfirm}
          />
        </div>
    </div>
  );

  return inline ? surface : (
    <div className="dialog-backdrop" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) onCancel(); }}>
      {surface}
    </div>
  );
}
