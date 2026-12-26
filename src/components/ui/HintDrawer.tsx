import { useId, useState, type ReactElement, type ReactNode } from "react";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface HintDrawerProps {
  title: string;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  state?: ComponentState;
  note?: string;
}

export function HintDrawer({
  title,
  children,
  open,
  defaultOpen = false,
  onOpenChange,
  state,
  note,
}: HintDrawerProps): ReactElement {
  const [internal, setInternal] = useState(defaultOpen);
  const isOpen = open ?? internal;
  const id = useId();
  const effective = resolveState(state, "default");

  function toggle(): void {
    const next = !isOpen;
    if (open === undefined) setInternal(next);
    onOpenChange?.(next);
  }

  return (
    <div className="drawer" data-state={effective} data-open={isOpen ? "true" : "false"}>
      <button
        type="button"
        className="drawer-trigger"
        aria-expanded={isOpen}
        aria-controls={id}
        disabled={effective === "disabled"}
        onClick={toggle}
      >
        <span>
          {title}
          {effective === "success" ? <Tick /> : null}
        </span>
        <span className="drawer-chevron" aria-hidden="true">⌄</span>
      </button>
      <div className="drawer-body" id={id} role="region" aria-label={title}>
        <div className="drawer-body-inner">
          <div className="drawer-content">
            {effective === "loading" ? "Loading hints…" : children}
            {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
