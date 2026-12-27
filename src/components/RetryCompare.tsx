import type { ReactElement } from "react";
import type { Score } from "../schemas/api";
import { Button } from "./ui";
import type { ComponentState } from "./ui/types";

export interface RetryCompareProps {
  question?: string;
  before: Score;
  after?: Score | null;
  state?: ComponentState;
  onRetry?: () => void;
}

const DIMENSIONS: ReadonlyArray<{ key: keyof Pick<Score, "clarity" | "evidence" | "empathy" | "brevity">; label: string }> = [
  { key: "clarity", label: "Clarity" },
  { key: "evidence", label: "Evidence" },
  { key: "empathy", label: "Empathy" },
  { key: "brevity", label: "Brevity" },
];

/** Before/after score comparison for answering the same question again. */
export function RetryCompare({
  question,
  before,
  after = null,
  state = "default",
  onRetry,
}: RetryCompareProps): ReactElement {
  const totalDelta = after ? after.total - before.total : null;

  return (
    <div className="ui-card retry-compare" data-state={state} aria-label="Retry score comparison">
      <div className="retry-compare-head">
        <div>
          <span className="ui-label" style={{ margin: 0 }}>Retry comparison</span>
          {question ? <p className="retry-compare-q">{question}</p> : null}
        </div>
        {totalDelta !== null ? (
          <span
            className={`retry-delta ${totalDelta > 0 ? "retry-delta--up" : totalDelta < 0 ? "retry-delta--down" : ""}`.trim()}
          >
            {totalDelta > 0 ? "+" : ""}{String(totalDelta)} pts
          </span>
        ) : null}
      </div>

      <div className="retry-compare-totals">
        <div className="retry-score-box">
          <span className="ui-label" style={{ margin: 0 }}>Before</span>
          <strong>{String(before.total)}/20</strong>
        </div>
        <div className="retry-score-box">
          <span className="ui-label" style={{ margin: 0 }}>After</span>
          <strong>{after ? `${String(after.total)}/20` : "—"}</strong>
        </div>
      </div>

      {after ? (
        <ul className="retry-dim-list">
          {DIMENSIONS.map((d) => {
            const diff = after[d.key] - before[d.key];
            return (
              <li key={d.key} className="retry-dim-row">
                <span>{d.label}</span>
                <span className="retry-dim-vals">
                  {String(before[d.key])} → {String(after[d.key])}
                  {diff !== 0 ? (
                    <em className={diff > 0 ? "retry-up" : "retry-down"}>
                      {" "}({diff > 0 ? "+" : ""}{String(diff)})
                    </em>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="ui-note">Retry the same question to see your before and after scores side by side.</p>
      )}

      {onRetry ? (
        <div style={{ marginTop: 10 }}>
          <Button label="Retry this question" variant="secondary" state={state} onClick={onRetry} />
        </div>
      ) : null}
    </div>
  );
}
