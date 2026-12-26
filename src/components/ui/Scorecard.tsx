import type { ReactElement } from "react";
import { useCountUp } from "../../hooks/useCountUp";
import type { Score } from "../../schemas/api";
import { ScoreMeter } from "./ScoreMeter";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

const DIMENSIONS: ReadonlyArray<{ key: keyof Omit<Score, "total" | "note">; label: string }> = [
  { key: "clarity", label: "Clarity" },
  { key: "evidence", label: "Evidence" },
  { key: "empathy", label: "Empathy" },
  { key: "brevity", label: "Brevity" },
];

export interface ScorecardProps {
  score: Score;
  state?: ComponentState;
}

export function Scorecard({ score, state }: ScorecardProps): ReactElement {
  const effective = resolveState(state, "default");
  const total = useCountUp(score.total, effective === "loading" ? 0 : 240);
  const meterState = effective === "default" ? undefined : effective;

  return (
    <section className="scorecard" data-state={effective} aria-label="Sparring score" aria-busy={effective === "loading" || undefined}>
      <div className="scorecard-head">
        <h3 style={{ fontSize: "1.05rem" }}>Score breakdown</h3>
        <span className="scorecard-total">
          {effective === "loading" ? "…" : `${String(total)}/20`}
          {effective === "success" ? <Tick /> : null}
        </span>
      </div>
      <div className="scorecard-grid">
        {DIMENSIONS.map(({ key, label }) => (
          <ScoreMeter
            key={key}
            label={label}
            value={score[key]}
            max={5}
            state={meterState}
          />
        ))}
      </div>
      {score.note ? (
        <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{score.note}</p>
      ) : null}
    </section>
  );
}
