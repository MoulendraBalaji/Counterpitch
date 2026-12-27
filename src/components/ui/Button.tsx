import { forwardRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { resolveState, type ComponentState } from "./types";
import { Tick } from "./Tick";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  block?: boolean;
  /** Optional trailing arrow that nudges on hover, press, and focus. */
  arrow?: boolean;
  /** Forces a visual state (used by the component preview). */
  state?: ComponentState;
  loading?: boolean;
  success?: boolean;
  error?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  label,
  variant = "primary",
  block = false,
  arrow = false,
  state,
  loading = false,
  success = false,
  error = false,
  icon,
  disabled,
  className = "",
  onClick,
  type = "button",
  ...rest
}, ref): ReactElement {
  const derived: ComponentState = disabled ? "disabled"
    : loading ? "loading"
    : success ? "success"
    : error ? "error"
    : "default";
  const effective = resolveState(state, derived);
  const inert = effective === "disabled" || effective === "loading";

  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      disabled={disabled || effective === "disabled"}
      aria-busy={effective === "loading" || undefined}
      data-state={effective}
      className={`ui-btn ui-btn--${variant}${block ? " ui-btn--block" : ""}${arrow ? " ui-btn--arrow" : ""} ${className}`.trim()}
      onClick={inert ? undefined : onClick}
    >
      <span className="ui-btn-content">
        {effective === "success" ? <Tick /> : icon}
        <span className="ui-btn-label">{label}</span>
        {arrow ? (
          <svg
            className="ui-btn-arrow"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3 8h9.5M8.5 3.5L13 8l-4.5 4.5"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
        <span className="ui-btn-spinner" aria-hidden="true" />
      </span>
    </button>
  );
});
