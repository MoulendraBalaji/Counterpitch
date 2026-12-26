import { forwardRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { resolveState, type ComponentState } from "./types";
import { Tick } from "./Tick";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  block?: boolean;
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
      className={`ui-btn ui-btn--${variant}${block ? " ui-btn--block" : ""} ${className}`.trim()}
      onClick={inert ? undefined : onClick}
    >
      <span className="ui-btn-content">
        {effective === "success" ? <Tick /> : icon}
        <span className="ui-btn-label">{label}</span>
        <span className="ui-btn-spinner" aria-hidden="true" />
      </span>
    </button>
  );
});
