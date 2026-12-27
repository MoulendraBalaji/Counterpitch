import type { ReactElement } from "react";
import type { ComponentState } from "./ui/types";

export interface ScoreTrendProps {
  totals: ReadonlyArray<number>;
  max?: number;
  state?: ComponentState;
  label?: string;
}

/** Compact inline SVG sparkline showing score totals across turns from session data. */
export function ScoreTrend({
  totals,
  max = 20,
  state = "default",
  label = "Score trend across turns",
}: ScoreTrendProps): ReactElement {
  const width = 200;
  const height = 48;
  const pad = 6;
  const points = totals.map((val, idx) => {
    const safeVal = Math.max(0, Math.min(max, val));
    const x = totals.length <= 1
      ? width / 2
      : pad + (idx / (totals.length - 1)) * (width - pad * 2);
    const y = height - pad - (safeVal / max) * (height - pad * 2);
    return { x, y, val: safeVal };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const first = totals[0];
  const last = totals[totals.length - 1];
  const delta = first !== undefined && last !== undefined && totals.length > 1 ? last - first : null;

  return (
    <figure className="score-trend" data-state={state} aria-label={label}>
      <div className="score-trend-head">
        <span className="ui-label" style={{ margin: 0 }}>Score trend</span>
        <span className="score-trend-meta">
          {totals.length === 0
            ? "No turns yet"
            : delta === null
              ? `${String(last)}/${String(max)}`
              : `${delta >= 0 ? "+" : ""}${String(delta)} vs T1`}
        </span>
      </div>
      <svg className="score-trend-svg" viewBox={`0 0 ${String(width)} ${String(height)}`} role="img" aria-label={label}>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} className="score-trend-base" />
        {points.length > 1 ? (
          <polyline points={polyline} className="score-trend-line" fill="none" />
        ) : null}
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={3.5} className="score-trend-dot" />
        ))}
      </svg>
    </figure>
  );
}
