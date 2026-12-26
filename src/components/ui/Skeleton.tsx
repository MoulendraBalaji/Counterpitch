import type { ReactElement } from "react";
import { resolveState, type ComponentState } from "./types";

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  lines?: number;
  label?: string;
  state?: ComponentState;
}

export function Skeleton({
  width = "100%",
  height,
  lines = 1,
  label = "Loading",
  state,
}: SkeletonProps): ReactElement {
  const effective = resolveState(state, "loading");

  if (lines > 1) {
    return (
      <div role="status" aria-label={label} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {Array.from({ length: lines }, (_, i) => (
          <div
            key={i}
            className="skeleton"
            data-state={effective}
            style={{ width: i === lines - 1 ? "72%" : width, height: height ?? 16 }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className="skeleton"
      data-state={effective}
      role="status"
      aria-label={label}
      style={{ width, height: height ?? 44 }}
    />
  );
}
