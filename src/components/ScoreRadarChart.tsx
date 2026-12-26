import type { ReactElement } from "react";

export interface ScoreAxes {
  clarity: number;
  evidence: number;
  empathy: number;
  brevity: number;
}

export interface ScoreRadarChartProps {
  values: ScoreAxes;
  max?: number;
  label?: string;
}

const AXES: ReadonlyArray<{ key: keyof ScoreAxes; label: string; angleDeg: number }> = [
  { key: "clarity", label: "Clarity", angleDeg: -90 },
  { key: "evidence", label: "Evidence", angleDeg: 0 },
  { key: "empathy", label: "Empathy", angleDeg: 90 },
  { key: "brevity", label: "Brevity", angleDeg: 180 },
];

function pointAt(cx: number, cy: number, radius: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius];
}

/** Accessible SVG 4-axis radar chart for sparring scores (0..max per axis). */
export function ScoreRadarChart({
  values,
  max = 5,
  label = "Score balance across clarity, evidence, empathy, and brevity",
}: ScoreRadarChartProps): ReactElement {
  const cx = 110;
  const cy = 96;
  const radius = 62;
  const rings = [0.25, 0.5, 0.75, 1];

  const dataPoints = AXES.map(({ key, angleDeg }) => {
    const ratio = Math.max(0, Math.min(1, values[key] / Math.max(1, max)));
    const [x, y] = pointAt(cx, cy, radius * Math.max(0.08, ratio), angleDeg);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const summary = AXES.map(({ key, label: l }) => `${l} ${String(Math.round(values[key] * 10) / 10)}/${String(max)}`).join(", ");

  return (
    <figure className="radar-chart" aria-label={label}>
      <svg viewBox="0 0 220 192" className="radar-svg" role="img" aria-label={`${label}: ${summary}`}>
        <title>{label}</title>
        <desc>{summary}</desc>

        {rings.map((r) => {
          const pts = AXES.map(({ angleDeg }) => {
            const [x, y] = pointAt(cx, cy, radius * r, angleDeg);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          }).join(" ");
          return <polygon key={r} points={pts} className="radar-ring" />;
        })}

        {AXES.map(({ key, label: axisLabel, angleDeg }) => {
          const [ax, ay] = pointAt(cx, cy, radius, angleDeg);
          const [lx, ly] = pointAt(cx, cy, radius + 22, angleDeg);
          const [dx, dy] = pointAt(cx, cy, radius * Math.max(0.08, Math.min(1, values[key] / Math.max(1, max))), angleDeg);
          return (
            <g key={key}>
              <line x1={cx} y1={cy} x2={ax} y2={ay} className="radar-axis" />
              <circle cx={dx} cy={dy} r="4" className="radar-dot" />
              <text x={lx} y={ly + 4} textAnchor="middle" className="radar-label">{axisLabel}</text>
            </g>
          );
        })}

        <polygon points={dataPoints} className="radar-area" />
      </svg>
    </figure>
  );
}
