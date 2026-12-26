import type { CSSProperties, ReactElement } from "react";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface TugBarProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  labels?: ReadonlyArray<string>;
  label?: string;
  state?: ComponentState;
  disabled?: boolean;
  loading?: boolean;
  error?: boolean;
  success?: boolean;
  note?: string;
}

export function TugBar({
  value,
  onChange,
  min = 0,
  max = 2,
  labels = ["Warm", "Standard", "Hard"],
  label = "Pressure",
  state,
  disabled = false,
  loading = false,
  error = false,
  success = false,
  note,
}: TugBarProps): ReactElement {
  const derived: ComponentState = disabled ? "disabled"
    : loading ? "loading"
    : success ? "success"
    : error ? "error"
    : "default";
  const effective = resolveState(state, derived);
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  const currentLabel = labels[clamped - min] ?? String(clamped);

  return (
    <div className="tug" data-state={effective}>
      <label className="ui-label" htmlFor={`tug-${label}`}>
        {label}
        {effective === "success" ? <Tick /> : null}
      </label>
      <input
        id={`tug-${label}`}
        className="tug-range"
        type="range"
        min={min}
        max={max}
        step={1}
        value={clamped}
        disabled={disabled || effective === "disabled"}
        aria-valuetext={currentLabel}
        aria-busy={effective === "loading" || undefined}
        style={{ "--tug-pos": `${String(pct)}%` } as CSSProperties}
        onChange={(ev) => { onChange(Number(ev.target.value)); }}
      />
      <div className="tug-scale" aria-hidden="true">
        {labels.map((l) => <span key={l}>{l}</span>)}
      </div>
      {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
    </div>
  );
}
