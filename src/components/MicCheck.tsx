import { useEffect, useState, type CSSProperties, type ReactElement } from "react";
import { Button } from "./ui";
import type { ComponentState } from "./ui/types";

export interface MicCheckProps {
  /** Live mic level 0..1. */
  level: number;
  recording: boolean;
  supported?: boolean;
  error?: string | null;
  state?: ComponentState;
  onToggle?: () => void;
  onSkip?: () => void;
}

const HEAR_THRESHOLD = 0.1;

/** Pre-round microphone check showing live level and "We can hear you!" confirmation; skippable. */
export function MicCheck({
  level,
  recording,
  supported = true,
  error = null,
  state,
  onToggle,
  onSkip,
}: MicCheckProps): ReactElement {
  const [heard, setHeard] = useState(false);
  const pct = Math.round(Math.max(0, Math.min(1, level)) * 100);

  useEffect(() => {
    if (level >= HEAR_THRESHOLD) setHeard(true);
  }, [level]);

  const isHeard = heard || state === "success";
  const effectiveState: ComponentState = state ?? (error ? "error" : isHeard ? "success" : "default");

  return (
    <div
      className="ui-card mic-check-card"
      data-state={effectiveState}
      style={{ "--mic-level": String(Math.max(0, Math.min(1, level))) } as CSSProperties}
    >
      <div className="mic-check-card-head">
        <span className="ui-label" style={{ margin: 0 }}>Mic check</span>
        {isHeard ? (
          <span className="mic-heard-pill" role="status">We can hear you</span>
        ) : (
          <span className="ui-note" style={{ margin: 0 }}>Typing still works if you skip</span>
        )}
      </div>

      <div
        className="mic-check-meter"
        role="meter"
        aria-label="Microphone level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${String(pct)} percent`}
      >
        <div className="mic-check-bar">
          <div className="mic-check-bar-fill" />
        </div>
      </div>

      <div className="mic-check-actions">
        <Button
          label={recording ? "Stop check" : "Test mic"}
          variant={recording ? "danger" : "primary"}
          state={state}
          disabled={!supported && !state}
          onClick={onToggle}
        />
        {onSkip ? (
          <Button label="Skip mic check" variant="ghost" onClick={onSkip} />
        ) : null}
        <span className="mic-check-pct" aria-hidden="true">{String(pct)}%</span>
      </div>

      {error ? <p className="alert" role="alert">{error}</p> : null}
    </div>
  );
}
