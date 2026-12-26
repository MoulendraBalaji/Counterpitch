import type { ReactElement, ReactNode } from "react";

export interface CountdownRingProps {
  active: boolean;
  /** Seconds remaining for the accessible value; visual drain reads --countdown directly. */
  secondsRemaining: number;
  durationSec?: number;
  children: ReactNode;
}

/** Drains an SVG ring around the mic over 28s without React renders on each frame. */
export function CountdownRing({
  active,
  secondsRemaining,
  durationSec = 28,
  children,
}: CountdownRingProps): ReactElement {
  return (
    <div
      className="countdown-host"
      data-active={active ? "true" : "false"}
      role="progressbar"
      aria-label="Answer time remaining"
      aria-valuemin={0}
      aria-valuemax={durationSec}
      aria-valuenow={active ? Math.max(0, Math.min(durationSec, Math.ceil(secondsRemaining))) : durationSec}
      aria-valuetext={active ? `${String(Math.max(0, Math.ceil(secondsRemaining)))} seconds left` : "Not recording"}
    >
      <svg className="countdown-svg" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="countdown-track" cx="50" cy="50" r="46" pathLength="100" />
        <circle className="countdown-progress" cx="50" cy="50" r="46" pathLength="100" />
      </svg>
      {children}
      {active ? (
        <span className="countdown-seconds" aria-hidden="true">
          {String(Math.max(0, Math.ceil(secondsRemaining)))}s
        </span>
      ) : null}
    </div>
  );
}
