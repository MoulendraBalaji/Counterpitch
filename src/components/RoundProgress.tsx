import type { ReactElement } from "react";
import { Button } from "./ui";
import type { ComponentState } from "./ui/types";

export interface RoundProgressProps {
  completed: number;
  goal?: number;
  state?: ComponentState;
  onOpenSummary?: () => void;
}

/** 5-question round goal progress bar that opens the existing session summary on completion. */
export function RoundProgress({
  completed,
  goal = 5,
  state,
  onOpenSummary,
}: RoundProgressProps): ReactElement {
  const safeGoal = Math.max(1, goal);
  const clamped = Math.max(0, Math.min(safeGoal, completed));
  const pct = Math.round((clamped / safeGoal) * 100);
  const done = completed >= safeGoal;
  const effectiveState: ComponentState = state ?? (done ? "success" : "default");

  return (
    <div className="round-progress" data-state={effectiveState} aria-label="Round goal progress">
      <div className="round-progress-head">
        <span className="ui-label" style={{ margin: 0 }}>
          {done ? `Goal reached · ${String(safeGoal)}/${String(safeGoal)}` : `Goal · ${String(clamped)}/${String(safeGoal)} questions`}
        </span>
        {done && onOpenSummary ? (
          <Button label="Open summary" variant="ghost" state={state} onClick={onOpenSummary} />
        ) : (
          <span className="round-progress-pct">{String(pct)}%</span>
        )}
      </div>
      <div
        className="round-progress-track"
        role="progressbar"
        aria-label="Questions completed toward goal"
        aria-valuemin={0}
        aria-valuemax={safeGoal}
        aria-valuenow={clamped}
      >
        <div className="round-progress-fill" style={{ transform: `scaleX(${String(pct / 100)})` }} />
      </div>
    </div>
  );
}
