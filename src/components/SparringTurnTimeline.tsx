import type { ReactElement } from "react";

export interface TimelineEntry {
  id: number;
  turnNumber: number;
  totalScore: number;
}

export interface SparringTurnTimelineProps {
  entries: ReadonlyArray<TimelineEntry>;
  onSelect: (turnId: number) => void;
}

/** Clickable horizontal timeline of scored turns in the active session. */
export function SparringTurnTimeline({ entries, onSelect }: SparringTurnTimelineProps): ReactElement | null {
  if (entries.length === 0) return null;

  return (
    <nav className="turn-timeline" aria-label="Sparring turn timeline">
      <span className="ui-label" style={{ margin: 0 }}>Turns</span>
      <ol className="turn-timeline-list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="timeline-chip"
              onClick={() => { onSelect(entry.id); }}
              aria-label={`Jump to turn ${String(entry.turnNumber)}, score ${String(entry.totalScore)} out of 20`}
            >
              <span className="timeline-chip-num">T{String(entry.turnNumber)}</span>
              <span className="timeline-chip-score">{String(entry.totalScore)}/20</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
