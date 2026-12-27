import type { ReactElement } from "react";

export interface RecordingTimerBarProps {
  active: boolean;
  elapsedMs: number;
  maxMs?: number;
}

function formatSec(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m)}:${String(s).padStart(2, "0")}`;
}

/** Horizontal recording timer bar showing elapsed time and draining limit. */
export function RecordingTimerBar({
  active,
  elapsedMs,
  maxMs = 28_000,
}: RecordingTimerBarProps): ReactElement {
  const pct = active ? Math.max(0, Math.min(100, (elapsedMs / maxMs) * 100)) : 0;
  const remainingSec = Math.max(0, Math.ceil((maxMs - elapsedMs) / 1000));
  const urgent = active && remainingSec <= 5;

  return (
    <div className="rec-timer" data-active={active ? "true" : "false"} data-urgent={urgent ? "true" : "false"}>
      <div className="rec-timer-meta">
        <span>{active ? `Recording · ${formatSec(elapsedMs)}` : "Max answer clip: 0:28"}</span>
        <span className="rec-timer-rem">{active ? `${String(remainingSec)}s left` : formatSec(maxMs)}</span>
      </div>
      <div
        className="rec-timer-track"
        role="progressbar"
        aria-label="Recording elapsed time"
        aria-valuemin={0}
        aria-valuemax={Math.round(maxMs / 1000)}
        aria-valuenow={active ? Math.min(Math.round(maxMs / 1000), Math.floor(elapsedMs / 1000)) : 0}
      >
        <div className="rec-timer-fill" style={{ transform: `scaleX(${String(pct / 100)})` }} />
      </div>
    </div>
  );
}
