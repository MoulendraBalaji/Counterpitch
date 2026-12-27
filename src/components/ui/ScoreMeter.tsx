import type { ReactElement } from "react";
import { useCountUp } from "../../hooks/useCountUp";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface ScoreMeterProps {
  value: number;
  max?: number;
  label: string;
  state?: ComponentState;
  note?: string;
}

export function ScoreMeter({
  value,
  max = 5,
  label,
  state,
  note,
}: ScoreMeterProps): ReactElement {
  const effective = resolveState(state, "default");
  const clamped = Math.max(0, Math.min(max, value));
  const display = useCountUp(clamped, effective === "loading" ? 0 : 220);
  const pct = max > 0 ? (clamped / max) * 100 : 0;

  return (
    <div
      className="meter"
      data-state={effective}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-busy={effective === "loading" || undefined}
    >
      <div className="meter-head">
        <span className="ui-label" style={{ marginBottom: 0 }}>{label}</span>
        <span className="meter-value">
          {effective === "loading" ? "…" : display}
          {effective === "success" ? <Tick /> : null}
        </span>
      </div>
      <div className="meter-track">
        <div className="meter-fill" style={{ transform: `scaleX(${String(pct / 100)})` }} />
      </div>
      {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
    </div>
  );
}
