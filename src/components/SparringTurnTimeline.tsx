import type { ReactElement } from "react";

export interface TimelineEntry {
  id: number;
  turnNumber: number;
  totalScore: number;
}

export interface SparringTurnTimelineProps {
  entries: ReadonlyArray<TimelineEntry>;
  selectedId?: number | null;
  onSelect: (turnId: number) => void;
}

/** Clickable horizontal timeline of scored turns selecting which turn is shown. */
export function SparringTurnTimeline({ entries, selectedId = null, onSelect }: SparringTurnTimelineProps): ReactElement | null {
  if (entries.length === 0) return null;

  return (
    <nav className="turn-timeline" aria-label="Sparring turn timeline">
      <span className="ui-label" style={{ margin: 0 }}>Turns</span>
      <ol className="turn-timeline-list">
        {entries.map((entry) => {
          const isSelected = selectedId === entry.id;
          return (
            <li key={entry.id}>
              <button
                type="button"
                className="timeline-chip"
                aria-pressed={isSelected}
                onClick={() => { onSelect(entry.id); }}
                aria-label={`Show turn ${String(entry.turnNumber)}, score ${String(entry.totalScore)} out of 20`}
              >
                <span className="timeline-chip-num">T{String(entry.turnNumber)}</span>
                <span className="timeline-chip-score">{String(entry.totalScore)}/20</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
