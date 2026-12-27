import type { ReactElement } from "react";

export interface LiveTranscriptPreviewProps {
  recording: boolean;
  transcribing: boolean;
  text: string;
  /** When folded inside the textarea box, avoid duplicating the full text block. */
  folded?: boolean;
  onClear?: () => void;
}

/** Shows the live recording state or current answer draft metadata before submitting to the coach. */
export function LiveTranscriptPreview({
  recording,
  transcribing,
  text,
  folded = false,
  onClear,
}: LiveTranscriptPreviewProps): ReactElement | null {
  const hasText = text.trim().length > 0;
  if (!recording && !transcribing && !hasText) return null;

  const words = hasText ? text.trim().split(/\s+/).length : 0;

  return (
    <aside
      className={folded ? "live-preview live-preview--folded" : "live-preview"}
      data-recording={recording ? "true" : "false"}
      aria-live="polite"
      aria-label="Transcript preview"
    >
      <div className="live-preview-head">
        <span className="ui-label" style={{ margin: 0 }}>
          {recording ? "Listening live…" : transcribing ? "Transcribing clip…" : "Draft ready"}
        </span>
        <div className="live-preview-right">
          <span className="live-preview-meta">
            {hasText ? `${String(words)} ${words === 1 ? "word" : "words"} · ${String(text.length)}/1200` : "Audio stays private"}
          </span>
          {hasText && onClear && !recording && !transcribing ? (
            <button type="button" className="live-preview-clear" onClick={onClear}>
              Clear draft
            </button>
          ) : null}
        </div>
      </div>
      {!folded ? (
        hasText ? (
          <p className="live-preview-text">{text}</p>
        ) : (
          <p className="live-preview-placeholder">
            {recording ? "Speak naturally — your transcript will appear here when you stop." : "Processing your audio with Sarvam STT…"}
          </p>
        )
      ) : !hasText ? (
        <p className="live-preview-placeholder">
          {recording ? "Speak naturally — your transcript appears here when you stop." : "Processing your audio with Sarvam STT…"}
        </p>
      ) : null}
    </aside>
  );
}
