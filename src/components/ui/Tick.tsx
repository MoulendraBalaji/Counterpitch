import type { ReactElement } from "react";

export function Tick(): ReactElement {
  return (
    <svg className="ui-tick" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}
