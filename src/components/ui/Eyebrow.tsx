import type { ReactElement } from "react";

export interface EyebrowProps {
  label: string;
  tone?: "default" | "stage" | "brand";
  className?: string;
}

/** Small-caps section eyebrow with a status dot. */
export function Eyebrow({ label, tone = "default", className = "" }: EyebrowProps): ReactElement {
  return (
    <span className={`ui-eyebrow ui-eyebrow--${tone} ${className}`.trim()}>
      <span className="ui-eyebrow-dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
