import type { ReactElement, RefObject } from "react";
import { OrbCanvas, type OrbState } from "./OrbCanvas";
import { RebuttalAudioPlayer } from "./RebuttalAudioPlayer";
import { Button, Eyebrow, Skeleton } from "./ui";
import type { ComponentState } from "./ui/types";

export interface QuestionCardProps {
  question: string | null;
  questionNumber?: number;
  source: "opening" | "follow-up";
  startingRound: boolean;
  orbActive: boolean;
  orbState?: OrbState;
  staticOrb?: boolean;
  state?: ComponentState;
  speakingLevelRef?: RefObject<number>;
  onSpeakingChange?: (speaking: boolean, level: number) => void;
  audio: { base64: string; mime: string; key: number } | null;
  audioWarning: string | null;
  disabled?: boolean;
  onNewQuestion: () => void;
  hintLoading?: boolean;
  onHint?: () => void;
}

/** Compact active-question stage card pairing a small animated orb, question number, prompt, and audio playback. */
export function QuestionCard({
  question,
  questionNumber = 1,
  source,
  startingRound,
  orbActive,
  orbState,
  staticOrb = false,
  state,
  speakingLevelRef,
  onSpeakingChange,
  audio,
  audioWarning,
  disabled = false,
  onNewQuestion,
  hintLoading = false,
  onHint,
}: QuestionCardProps): ReactElement {
  const eyebrowLabel = source === "follow-up"
    ? `Q${String(questionNumber)} · Follow-up`
    : `Q${String(questionNumber)} · Opening question`;

  return (
    <section
      className="question-card"
      data-state={state}
      aria-label="Current question"
      aria-live="polite"
      aria-busy={startingRound || state === "loading"}
    >
      <div className="question-card-top">
        <div className="question-orb">
          {staticOrb ? (
            <div className={`orb-fallback orb-fallback--${orbState ?? (orbActive ? "thinking" : "idle")}`} aria-hidden="true">
              <span className="orb-fallback-core" />
            </div>
          ) : (
            <OrbCanvas active={orbActive} state={orbState} speakingLevelRef={speakingLevelRef} />
          )}
        </div>
        <div className="question-card-body">
          <div className="question-card-head">
            <Eyebrow tone="stage" label={eyebrowLabel} />
            <div className="question-card-btns">
              {onHint ? (
                <Button
                  label="Hint in my language"
                  variant="ghost"
                  loading={hintLoading}
                  disabled={disabled || hintLoading}
                  onClick={onHint}
                />
              ) : null}
              <Button
                label="New question"
                variant="ghost"
                disabled={disabled || startingRound}
                onClick={onNewQuestion}
              />
            </div>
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
          onSpeakingChange={onSpeakingChange}
        />
      ) : audioWarning ? (
        <p className="status question-card-warn" role="status">
          {audioWarning}
        </p>
      ) : null}
    </section>
  );
}
