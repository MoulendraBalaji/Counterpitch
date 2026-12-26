import type { ReactElement, ReactNode } from "react";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
  state?: ComponentState;
  note?: string;
}

export function EmptyState({
  title,
  description,
  action,
  icon = "✦",
  state,
  note,
}: EmptyStateProps): ReactElement {
  const effective = resolveState(state, "default");

  return (
    <div
      className="empty"
      data-state={effective}
      tabIndex={effective === "focus" ? 0 : undefined}
    >
      <span className="empty-icon" aria-hidden="true">{icon}</span>
      <h3 style={{ fontSize: "1.1rem" }}>
        {title}
        {effective === "success" ? <Tick /> : null}
      </h3>
      <p className="ui-note" style={{ marginTop: 0 }}>{description}</p>
      {action}
      {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
    </div>
  );
}
