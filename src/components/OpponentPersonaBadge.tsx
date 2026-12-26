import type { ReactElement } from "react";
import type { Difficulty, LanguageCode, ScenarioKind } from "../schemas/api";
import { LANGUAGES } from "../schemas/languages";

const PERSONAS: Record<ScenarioKind, { name: string; tag: string }> = {
  interview: { name: "The Grill", tag: "Tech" },
  salary: { name: "The Wall", tag: "Salary" },
  pitch: { name: "The Sceptic", tag: "Client" },
};

const DIFF_LABEL: Record<Difficulty, string> = {
  warm: "Warm",
  standard: "Standard",
  hard: "Hard",
};

export interface OpponentPersonaBadgeProps {
  scenario: ScenarioKind;
  difficulty: Difficulty;
  languageCode: LanguageCode;
  onSwitch?: () => void;
}

/** Compact persona pill showing active opponent, pressure level, and language script. */
export function OpponentPersonaBadge({
  scenario,
  difficulty,
  languageCode,
  onSwitch,
}: OpponentPersonaBadgeProps): ReactElement {
  const persona = PERSONAS[scenario];
  const lang = LANGUAGES.find((l) => l.value === languageCode);

  const content = (
    <>
      <span className="persona-badge-dot" aria-hidden="true" />
      <span className="persona-badge-name">{persona.name}</span>
      <span className="persona-badge-sep" aria-hidden="true">·</span>
      <span className="persona-badge-meta">{persona.tag}</span>
      <span className="persona-badge-sep" aria-hidden="true">·</span>
      <span className="persona-badge-meta">{DIFF_LABEL[difficulty]}</span>
      {lang ? (
        <>
          <span className="persona-badge-sep" aria-hidden="true">·</span>
          <span className="persona-badge-meta" lang={lang.value}>{lang.native}</span>
        </>
      ) : null}
    </>
  );

  if (onSwitch) {
    return (
      <button
        type="button"
        className="persona-badge"
        onClick={onSwitch}
        aria-label={`Opponent ${persona.name}, ${persona.tag}, ${DIFF_LABEL[difficulty]}, ${lang?.label ?? languageCode}. Click to switch opponent.`}
      >
        {content}
      </button>
    );
  }
  return <div className="persona-badge" aria-label={`Active opponent: ${persona.name}`}>{content}</div>;
}
