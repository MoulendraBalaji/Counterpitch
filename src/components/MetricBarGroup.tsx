import type { ReactElement } from "react";
import type { ScoreAxes } from "./ScoreRadarChart";

export interface MetricBarGroupProps {
  values: ScoreAxes;
  max?: number;
  label?: string;
}

const ITEMS: ReadonlyArray<{ key: keyof ScoreAxes; label: string }> = [
  { key: "clarity", label: "Clarity" },
  { key: "evidence", label: "Evidence" },
  { key: "empathy", label: "Empathy" },
  { key: "brevity", label: "Brevity" },
];

/** Compact horizontal metric bars for per-turn or averaged session breakdowns. */
export function MetricBarGroup({
  values,
  max = 5,
  label = "Score metrics",
}: MetricBarGroupProps): ReactElement {
  return (
    <div className="metric-bars" role="group" aria-label={label}>
      {ITEMS.map(({ key, label: itemLabel }) => {
        const clamped = Math.max(0, Math.min(max, values[key]));
        const pct = (clamped / Math.max(1, max)) * 100;
        const formatted = Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(1);
        return (
          <div className="metric-bar-row" key={key}>
            <div className="metric-bar-head">
              <span className="metric-bar-name">{itemLabel}</span>
              <span className="metric-bar-val">{formatted}/{String(max)}</span>
            </div>
            <div className="metric-bar-track" aria-hidden="true">
              <div className="metric-bar-fill" style={{ transform: `scaleX(${String(pct / 100)})` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
