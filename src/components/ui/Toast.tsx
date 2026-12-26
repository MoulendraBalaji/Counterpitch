import { useEffect, type ReactElement } from "react";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface ToastProps {
  message: string;
  state?: ComponentState;
  onDismiss?: () => void;
  /** Auto-dismiss delay in ms; omit to keep the toast until dismissed. */
  duration?: number;
}

export function Toast({ message, state, onDismiss, duration }: ToastProps): ReactElement {
  const effective = resolveState(state, "default");

  useEffect(() => {
    if (!duration || !onDismiss) return;
    const timer = setTimeout(onDismiss, duration);
    return () => { clearTimeout(timer); };
  }, [duration, onDismiss]);

  return (
    <div className="toast" data-state={effective} role={effective === "error" ? "alert" : "status"}>
      {effective === "success" ? <Tick /> : null}
      {effective === "loading" ? <span className="ui-btn-spinner" style={{ position: "static", margin: 0, display: "block" }} aria-hidden="true" /> : null}
      <span className="toast-message">{message}</span>
      {onDismiss ? (
        <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={onDismiss}>
          ×
        </button>
      ) : null}
    </div>
  );
}
