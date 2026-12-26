import type { ReactElement } from "react";
import { Tick } from "./Tick";
import { resolveState, type ComponentState } from "./types";

export interface TranscriptBubbleProps {
  text: string;
  role?: "user" | "coach";
  label?: string;
  state?: ComponentState;
  note?: string;
}

export function TranscriptBubble({
  text,
  role = "coach",
  label,
  state,
  note,
}: TranscriptBubbleProps): ReactElement {
  const effective = resolveState(state, "default");

  return (
    <figure style={{ margin: 0 }} data-state={effective}>
      {label ? <figcaption className="ui-label">{label}</figcaption> : null}
      <div
        className={`bubble bubble--${role}`}
        data-state={effective}
        aria-busy={effective === "loading" || undefined}
      >
        {effective === "loading" ? (
          <span className="bubble-dots" aria-label="Waiting for text">
            <i /><i /><i />
          </span>
        ) : (
          <>
            {effective === "success" ? <Tick /> : null}
            {text}
          </>
        )}
      </div>
      {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
    </figure>
  );
}
