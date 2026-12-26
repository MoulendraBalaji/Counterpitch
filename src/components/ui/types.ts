export const COMPONENT_STATES = [
  "default",
  "hover",
  "pressed",
  "focus",
  "loading",
  "disabled",
  "success",
  "error",
] as const;

export type ComponentState = (typeof COMPONENT_STATES)[number];

/** A forced preview state overrides the derived runtime state. */
export function resolveState(forced: ComponentState | undefined, derived: ComponentState): ComponentState {
  return forced ?? derived;
}
