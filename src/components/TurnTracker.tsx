import type { ReactElement } from "react";
import type { TurnStage } from "../schemas/api";
export type { TurnStage };

const TURN_STAGES: ReadonlyArray<{ id: TurnStage; label: string }> = [
  { id: "you_answer", label: "You answer" },
  { id: "judged", label: "Judged" },
  { id: "push_back", label: "They push back" },
];

export interface TurnTrackerProps {
  waiting: boolean;
  /**
   * Real stage emitted by the API stream. Leave null when the endpoint does not stream;
   * stage progress is never inferred from elapsed time.
   */
  streamedStage?: TurnStage | null;
  streaming?: boolean;
}

export function TurnTracker({ waiting, streamedStage = null, streaming = false }: TurnTrackerProps): ReactElement {
  const stageIndex = streaming && streamedStage
    ? TURN_STAGES.findIndex((s) => s.id === streamedStage)
    : -1;

  return (
    <div className="turn-tracker" data-waiting={waiting ? "true" : "false"} aria-label="Turn progress">
      <ol className="turn-stages">
        {TURN_STAGES.map((stage, i) => {
          const complete = stageIndex > i;
          const active = stageIndex === i;
          return (
            <li
              key={stage.id}
              className="turn-stage"
              data-state={complete ? "done" : active ? "active" : "idle"}
              aria-current={active ? "step" : undefined}
            >
              <span className="turn-stage-dot" aria-hidden="true">{complete ? "✓" : String(i + 1)}</span>
              <span>{stage.label}</span>
            </li>
          );
        })}
      </ol>
      {waiting ? (
        <div className="volley-track" aria-hidden="true">
          <span className="volley-ball" />
        </div>
      ) : (
        <div className="volley-track volley-track--quiet" aria-hidden="true" />
      )}
      <p className="turn-status" role="status">
        {waiting
          ? (stageIndex >= 0
            ? `Waiting… ${TURN_STAGES[stageIndex]?.label ?? "Working"}`
            : "Waiting for your counterpart…")
          : "Ready when you are"}
      </p>
    </div>
  );
}
