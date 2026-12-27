import type { ReactElement } from "react";
import { OrbCanvas } from "./OrbCanvas";
import { RebuttalAudioPlayer } from "./RebuttalAudioPlayer";
import { Button, Skeleton } from "./ui";

export interface QuestionCardProps {
  question: string | null;
  source: "opening" | "follow-up";
  startingRound: boolean;
  orbActive: boolean;
  audio: { base64: string; mime: string; key: number } | null;
  audioWarning: string | null;
  disabled?: boolean;
  onNewQuestion: () => void;
}

/** Compact active-question card pairing a small animated orb, current prompt, and audio playback. */
export function QuestionCard({
  question,
  source,
  startingRound,
  orbActive,
  audio,
  audioWarning,
  disabled = false,
  onNewQuestion,
}: QuestionCardProps): ReactElement {
  return (
    <section
      className="question-card"
      aria-label="Current question"
      aria-live="polite"
      aria-busy={startingRound}
    >
      <div className="question-card-top">
        <div className="question-orb">
          <OrbCanvas active={orbActive} />
        </div>
        <div className="question-card-body">
          <div className="question-card-head">
            <span className="ui-label" style={{ margin: 0 }}>
              {source === "follow-up" ? "Current question · Follow-up" : "Your opening question"}
            </span>
            <Button
              label="New question"
              variant="ghost"
              disabled={disabled || startingRound}
              onClick={onNewQuestion}
            />
          </div>
          {startingRound && !question ? (
            <div style={{ marginTop: 6 }}>
              <Skeleton lines={2} height={18} label="Loading opening question" />
            </div>
          ) : (
            <p className="question-card-text" data-testid="current-question">
              {question ?? "Starting your round…"}
            </p>
          )}
        </div>
      </div>

      {audio ? (
        <RebuttalAudioPlayer
          key={audio.key}
          audioBase64={audio.base64}
          mime={audio.mime}
          label="Hear the question"
          autoPlay
        />
      ) : audioWarning ? (
        <p className="status question-card-warn" role="status">
          {audioWarning}
        </p>
      ) : null}
    </section>
  );
}
