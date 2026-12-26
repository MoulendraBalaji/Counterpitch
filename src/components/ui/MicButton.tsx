import type { CSSProperties, ReactElement } from "react";
import { Button, type ButtonProps } from "./Button";

export interface MicButtonProps extends Omit<ButtonProps, "label" | "icon"> {
  recording?: boolean;
  /** Normalised ring amplitude (0..1). Omit to follow live microphone level. */
  level?: number;
  idleLabel?: string;
  activeLabel?: string;
  /** Circular 64px control for use inside a countdown ring. */
  round?: boolean;
}

function MicIcon({ recording, round }: { recording: boolean; round: boolean }): ReactElement {
  if (round) {
    return (
      <svg className="mic-glyph" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="rec-dot"
      style={{
        backgroundColor: recording ? "var(--coral)" : "currentColor",
        width: 10,
        height: 10,
      }}
    />
  );
}

export function MicButton({
  recording = false,
  level,
  idleLabel = "Record answer",
  activeLabel = "Stop & transcribe",
  round = false,
  state,
  disabled,
  loading,
  success,
  error,
  className = "",
  ...rest
}: MicButtonProps): ReactElement {
  const style = level === undefined ? undefined : { "--mic-level": String(level) } as CSSProperties;

  return (
    <span className="mic-host" style={style}>
      <span className="mic-rings" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="mic-ring" style={{ "--ring-i": String(i) } as CSSProperties} />
        ))}
      </span>
      <Button
        {...rest}
        variant="secondary"
        className={`mic-btn${round ? " mic-btn--round" : ""} ${className}`.trim()}
        label={recording ? activeLabel : idleLabel}
        aria-label={recording ? "Stop recording and transcribe" : "Start recording"}
        data-recording={recording ? "true" : "false"}
        state={state}
        disabled={disabled}
        loading={loading}
        success={success}
        error={error}
        icon={<MicIcon recording={recording} round={round} />}
      />
    </span>
  );
}
