import type { ReactElement } from "react";
import { Button } from "./ui";

export interface InlineErrorBannerProps {
  message: string;
  requestId?: string | null;
  onRetry?: () => void;
  onDismiss?: () => void;
}

/** Accessible inline coral alert banner for recoverable API or microphone errors. */
export function InlineErrorBanner({
  message,
  requestId,
  onRetry,
  onDismiss,
}: InlineErrorBannerProps): ReactElement {
  return (
    <div className="inline-error" role="alert" aria-live="assertive">
      <div className="inline-error-body">
        <span className="inline-error-dot" aria-hidden="true">!</span>
        <div className="inline-error-text">
          <p>{message}</p>
          {requestId ? <span className="inline-error-ref">Ref: {requestId}</span> : null}
        </div>
      </div>
      {(onRetry || onDismiss) ? (
        <div className="inline-error-actions">
          {onRetry ? <Button label="Retry" variant="secondary" onClick={onRetry} /> : null}
          {onDismiss ? <Button label="Dismiss" variant="ghost" onClick={onDismiss} /> : null}
        </div>
      ) : null}
    </div>
  );
}
