import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { resolveState, type ComponentState } from "./types";

export interface TabOption<T extends string = string> {
  value: T;
  label: string;
}

export interface ScenarioTabsProps<T extends string = string> {
  options: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label?: string;
  state?: ComponentState;
  disabled?: boolean;
  loading?: boolean;
  error?: boolean;
  success?: boolean;
}

export function ScenarioTabs<T extends string = string>({
  options,
  value,
  onChange,
  label = "Scenario",
  state,
  disabled = false,
  loading = false,
  error = false,
  success = false,
}: ScenarioTabsProps<T>): ReactElement {
  const derived: ComponentState = disabled ? "disabled"
    : loading ? "loading"
    : success ? "success"
    : error ? "error"
    : "default";
  const effective = resolveState(state, derived);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [indicator, setIndicator] = useState({ x: 0, width: 0 });

  useLayoutEffect(() => {
    const index = options.findIndex((o) => o.value === value);
    const active = tabRefs.current[index];
    if (active) setIndicator({ x: active.offsetLeft, width: active.offsetWidth });
  }, [options, value]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const index = options.findIndex((o) => o.value === value);
      const active = tabRefs.current[index];
      if (active) setIndicator({ x: active.offsetLeft, width: active.offsetWidth });
    });
    observer.observe(track);
    return () => { observer.disconnect(); };
  }, [options, value]);

  return (
    <div className="tabs" data-state={effective} role="group" aria-label={label}>
      <div className="tabs-track" ref={trackRef}>
        <span
          className="tabs-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${String(indicator.x)}px)`, width: `${String(indicator.width)}px` }}
        />
        {options.map((opt, i) => (
          <button
            key={opt.value}
            ref={(el) => { tabRefs.current[i] = el; }}
            type="button"
            className="tabs-tab"
            aria-pressed={opt.value === value}
            disabled={disabled || effective === "disabled"}
            onClick={() => { onChange(opt.value); }}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
