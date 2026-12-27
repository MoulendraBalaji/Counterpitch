import type { CSSProperties, ReactElement } from "react";

export interface StackedLinesProps {
  lines: ReadonlyArray<string>;
  className?: string;
}

/** Clip-mask line reveal (900ms ease-out-expo). Renders static immediately under reduced motion. */
export function StackedLines({ lines, className = "" }: StackedLinesProps): ReactElement {
  return (
    <span className={`stacked-lines ${className}`.trim()}>
      {lines.map((line, i) => (
        <span className="stacked-line-mask" key={`${line}-${String(i)}`}>
          <span
            className="stacked-line-inner"
            style={{ "--line-delay": `${String(i * 90)}ms` } as CSSProperties}
          >
            {line}
          </span>
        </span>
      ))}
    </span>
  );
}
