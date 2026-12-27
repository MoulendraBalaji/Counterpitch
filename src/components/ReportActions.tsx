import { useState, type ReactElement } from "react";
import type { TurnResponse } from "../schemas/api";
import { Button, Toast } from "./ui";
import type { ComponentState } from "./ui/types";

export interface ReportRound {
  id: number;
  response: TurnResponse;
}

export interface ReportActionsProps {
  rounds: ReadonlyArray<ReportRound>;
  state?: ComponentState;
}

function buildTextReport(rounds: ReadonlyArray<ReportRound>): string {
  if (rounds.length === 0) return "CounterPitch Session Summary\nNo turns completed yet.";
  const avg = (fn: (r: ReportRound) => number): string =>
    (rounds.reduce((sum, r) => sum + fn(r), 0) / rounds.length).toFixed(1);
  const lines: string[] = [
    "CounterPitch Session Summary",
    `Turns completed: ${String(rounds.length)}`,
    `Average score: ${avg((r) => r.response.score.total)}/20`,
    `Clarity: ${avg((r) => r.response.score.clarity)}/5 | Evidence: ${avg((r) => r.response.score.evidence)}/5 | Empathy: ${avg((r) => r.response.score.empathy)}/5 | Brevity: ${avg((r) => r.response.score.brevity)}/5`,
    "",
  ];
  rounds.forEach((round, i) => {
    const r = round.response;
    lines.push(`--- Turn ${String(i + 1)}${r.isRetry ? " (Retry)" : ""} ---`);
    if (r.question) lines.push(`Question: ${r.question}`);
    lines.push(`Answer: ${r.transcript}`);
    if (r.prism) lines.push(`Answered: ${r.prism.answered ? "yes" : "no"} (clarity ${String(r.prism.clarityScore)}/5, directness ${String(r.prism.directnessScore)}/5)`);
    lines.push(`Score: ${String(r.score.total)}/20 (${r.score.note})`);
    lines.push(`Rebuttal: ${r.rebuttal}`);
    lines.push(`Coaching: ${r.coaching}`);
    lines.push("");
  });
  return lines.join("\n").trim();
}

/** Copy or download the session summary as plain text using existing Button and Toast styles. */
export function ReportActions({ rounds, state }: ReportActionsProps): ReactElement {
  const [notice, setNotice] = useState<{ msg: string; kind: ComponentState } | null>(null);
  const disabled = rounds.length === 0 && !state;

  const handleCopy = async (): Promise<void> => {
    const text = buildTextReport(rounds);
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ msg: "Summary copied as text.", kind: "success" });
    } catch {
      setNotice({ msg: "Could not access clipboard. Try Download .txt instead.", kind: "error" });
    }
  };

  const handleDownload = (): void => {
    const text = buildTextReport(rounds);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "counterpitch-summary.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice({ msg: "Summary downloaded.", kind: "success" });
  };

  return (
    <div className="report-actions" aria-label="Report actions">
      <div className="report-actions-row">
        <Button
          label="Copy summary"
          variant="secondary"
          state={state}
          disabled={disabled}
          onClick={() => { void handleCopy(); }}
        />
        <Button
          label="Download .txt"
          variant="ghost"
          state={state}
          disabled={disabled}
          onClick={handleDownload}
        />
      </div>
      {notice ? (
        <div style={{ marginTop: 8 }}>
          <Toast message={notice.msg} state={notice.kind} onDismiss={() => { setNotice(null); }} duration={3500} />
        </div>
      ) : null}
    </div>
  );
}
