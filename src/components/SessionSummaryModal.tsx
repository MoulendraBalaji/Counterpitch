import { useEffect, useRef, type ReactElement } from "react";
import type { TurnResponse } from "../schemas/api";
import { MetricBarGroup } from "./MetricBarGroup";
import { ReportActions } from "./ReportActions";
import { ScoreRadarChart } from "./ScoreRadarChart";
import { ScoreTrend } from "./ScoreTrend";
import { Button } from "./ui";

export interface SummaryRound {
  id: number;
  response: TurnResponse;
}

export interface SessionSummaryModalProps {
  open: boolean;
  rounds: ReadonlyArray<SummaryRound>;
  onClose: () => void;
  onClearSession: () => void;
}

/** Accessible session recap modal with Escape handling, focus restore, radar chart, and averages. */
export function SessionSummaryModal({
  open,
  rounds,
  onClose,
  onClearSession,
}: SessionSummaryModalProps): ReactElement | null {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openerRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const count = rounds.length;
  const avg = (fn: (r: SummaryRound) => number): number =>
    count === 0 ? 0 : Math.round((rounds.reduce((sum, r) => sum + fn(r), 0) / count) * 10) / 10;

  const averages = {
    clarity: avg((r) => r.response.score.clarity),
    evidence: avg((r) => r.response.score.evidence),
    empathy: avg((r) => r.response.score.empathy),
    brevity: avg((r) => r.response.score.brevity),
  };
  const avgTotal = avg((r) => r.response.score.total);
  const best = rounds.reduce<SummaryRound | null>(
    (top, r) => (!top || r.response.score.total > top.response.score.total ? r : top),
    null,
  );

  return (
    <div
      className="dialog-backdrop"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="dialog summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="summary-modal-title"
      >
        <div className="summary-modal-head">
          <div>
            <p className="ui-label" style={{ margin: 0 }}>Session recap</p>
            <h2 id="summary-modal-title">
              {count === 0 ? "No turns yet" : `${String(count)} ${count === 1 ? "turn" : "turns"} completed`}
            </h2>
          </div>
          <Button ref={closeBtnRef} label="Close" variant="ghost" onClick={onClose} />
        </div>

        {count > 0 ? (
          <>
            <div className="summary-kpis">
              <div className="summary-kpi">
                <span className="ui-label" style={{ margin: 0 }}>Average</span>
                <strong>{avgTotal.toFixed(1)}/20</strong>
              </div>
              <div className="summary-kpi">
                <span className="ui-label" style={{ margin: 0 }}>Best turn</span>
                <strong>{best ? `${String(best.response.score.total)}/20` : "—"}</strong>
              </div>
              <div className="summary-kpi">
                <span className="ui-label" style={{ margin: 0 }}>Turns</span>
                <strong>{String(count)}</strong>
              </div>
            </div>

            <div className="summary-charts">
              <ScoreRadarChart values={averages} label="Average score balance" />
              <MetricBarGroup values={averages} label="Average dimension scores" />
            </div>

            <div style={{ marginTop: 12 }}>
              <ScoreTrend totals={rounds.map((r) => r.response.score.total)} />
            </div>

            {best ? (
              <div className="summary-best">
                <span className="ui-label" style={{ margin: 0 }}>Strongest note</span>
                <p style={{ margin: "4px 0 0" }}>{best.response.score.note || best.response.coaching}</p>
              </div>
            ) : null}

            <div style={{ marginTop: 14 }}>
              <ReportActions rounds={rounds} />
            </div>
          </>
        ) : (
          <p className="ui-note">Complete at least one sparring turn to see your radar chart and score breakdown.</p>
        )}

        <div className="dialog-actions">
          <Button label="Clear session" variant="danger" disabled={count === 0} onClick={onClearSession} />
          <Button label="Keep sparring" onClick={onClose} />
        </div>
      </div>
    </div>
  );
}
