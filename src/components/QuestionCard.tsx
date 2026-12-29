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
  error?: string | null;
  onRetry?: () => void;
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

/** Compact active-question stage card: question first as the largest text, small actions below. */
export function QuestionCard({
  question,
  questionNumber = 1,
  source,
  startingRound,
  error = null,
  onRetry,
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
          <Eyebrow tone="stage" label={eyebrowLabel} />
          {startingRound && !question ? (
            <div style={{ marginTop: 8 }}>
              <Skeleton lines={2} height={20} label="Loading opening question" />
            </div>
          ) : error && !question ? (
            <div className="question-card-error" role="alert">
              <p className="question-card-error-text" data-testid="current-question">{error}</p>
              {onRetry ? (
                <Button
                  label="Retry"
                  variant="ghost"
                  disabled={disabled}
                  onClick={onRetry}
                />
              ) : null}
            </div>
          ) : (
            <p key={question ?? "loading"} className="question-card-text question-reveal" data-testid="current-question">
              {question ?? "Starting your round…"}
            </p>
          )}
        </div>
      </div>

      <div className="question-card-actions">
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
