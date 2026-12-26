import type { ReactElement } from "react";
import { LanguageCodeSchema, type LanguageCode } from "../../schemas/api";
import { LANGUAGES } from "../../schemas/languages";
import { resolveState, type ComponentState } from "./types";

export interface LanguagePickerProps {
  value: LanguageCode;
  onChange: (value: LanguageCode) => void;
  label?: string;
  state?: ComponentState;
  disabled?: boolean;
  loading?: boolean;
  error?: boolean;
  success?: boolean;
  note?: string;
}

export function LanguagePicker({
  value,
  onChange,
  label = "Language",
  state,
  disabled = false,
  loading = false,
  error = false,
  success = false,
  note,
}: LanguagePickerProps): ReactElement {
  const derived: ComponentState = disabled ? "disabled"
    : loading ? "loading"
    : success ? "success"
    : error ? "error"
    : "default";
  const effective = resolveState(state, derived);

  return (
    <div className="picker" data-state={effective}>
      <label className="ui-label" htmlFor={`lang-${label}`}>{label}</label>
      <select
        id={`lang-${label}`}
        className="picker-select"
        value={value}
        disabled={disabled || effective === "disabled"}
        aria-invalid={effective === "error" || undefined}
        aria-busy={effective === "loading" || undefined}
        onChange={(ev) => {
          const parsed = LanguageCodeSchema.safeParse(ev.target.value);
          if (parsed.success) onChange(parsed.data);
        }}
      >
        {LANGUAGES.map((lang) => <option key={lang.value} value={lang.value}>{lang.label}</option>)}
      </select>
      {note ? <p className={`ui-note${effective === "error" ? " ui-note--error" : ""}`}>{note}</p> : null}
    </div>
  );
}
