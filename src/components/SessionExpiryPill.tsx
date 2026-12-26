import { useEffect, useState, type ReactElement } from "react";

export interface SessionExpiryPillProps {
  /** Unix ms timestamp when the server session was created. */
  createdAt: number | null;
  ttlSec?: number;
}

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m)}:${String(s).padStart(2, "0")}`;
}

/** Live countdown pill showing remaining time in the 1-hour private Supabase session. */
export function SessionExpiryPill({ createdAt, ttlSec = 3600 }: SessionExpiryPillProps): ReactElement {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!createdAt) return undefined;
    const id = window.setInterval(() => { setNow(Date.now()); }, 1000);
    return () => { window.clearInterval(id); };
  }, [createdAt]);

  if (!createdAt) {
    return (
      <span className="expiry-pill" data-state="idle" role="status" aria-live="polite">
        <span className="expiry-dot" aria-hidden="true" />
        1h private session
      </span>
    );
  }

  const remainingMs = Math.max(0, createdAt + ttlSec * 1000 - now);
  const expired = remainingMs <= 0;
  const low = !expired && remainingMs <= 5 * 60 * 1000;

  return (
    <span
      className="expiry-pill"
      data-state={expired ? "expired" : low ? "low" : "ok"}
      role="status"
      aria-live={expired || low ? "polite" : "off"}
    >
      <span className="expiry-dot" aria-hidden="true" />
      {expired ? "Session expired" : `${formatCountdown(remainingMs)} left`}
    </span>
  );
}
