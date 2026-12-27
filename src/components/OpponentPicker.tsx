import type { ReactElement } from "react";
import type { LanguageCode, ScenarioKind } from "../schemas/api";
import { LANGUAGES } from "../schemas/languages";
import { Button, Eyebrow, StackedLines } from "./ui";

const OPPONENTS: ReadonlyArray<{
  value: ScenarioKind;
  name: string;
  tag: string;
  line: string;
  glyph: string;
}> = [
  { value: "interview", name: "The Grill", tag: "Tech", line: "Sharp follow-ups on trade-offs and scale.", glyph: "01" },
  { value: "salary", name: "The Wall", tag: "Salary", line: "Holds firm on band, leverage, and numbers.", glyph: "02" },
  { value: "pitch", name: "The Sceptic", tag: "Client", line: "Asks why this matters and why now.", glyph: "03" },
];

export interface OpponentPickerProps {
  scenario: ScenarioKind;
  onScenario: (value: ScenarioKind) => void;
  languageCode: LanguageCode;
  onLanguage: (value: LanguageCode) => void;
  onContinue?: () => void;
  continueLabel?: string;
  hideHeader?: boolean;
}

export function OpponentPicker({
  scenario,
  onScenario,
  languageCode,
  onLanguage,
  onContinue,
  continueLabel = "Start sparring",
  hideHeader = false,
}: OpponentPickerProps): ReactElement {
  return (
    <section className={hideHeader ? "entry entry--embedded" : "entry"} aria-labelledby={hideHeader ? undefined : "opponent-heading"} aria-label={hideHeader ? "Pick your opponent and language" : undefined}>
      {!hideHeader ? (
        <>
          <Eyebrow label="Pick your opponent" />
          <h1 id="opponent-heading" className="entry-title">
            <StackedLines lines={["Who will push back?"]} />
          </h1>
          <p className="entry-sub">
            Choose the voice across the table and the language you want to speak in.
          </p>
        </>
      ) : (
        <div className="entry-embedded-head">
          <Eyebrow label="Choose your counterpart" />
          <p className="entry-sub" style={{ margin: "6px 0 14px" }}>
            Pick the voice across the table and the language you want to speak in.
          </p>
        </div>
      )}

      <div className="opponent-grid" role="group" aria-label="Opponents">
        {OPPONENTS.map((opp) => {
          const active = scenario === opp.value;
          return (
            <button
              key={opp.value}
              type="button"
              className="opponent-card"
              data-active={active ? "true" : "false"}
              aria-pressed={active}
              aria-label={`${opp.name}, ${opp.tag}: ${opp.line}`}
              onClick={() => { onScenario(opp.value); }}
            >
              <span className="opponent-top">
                <span className="opponent-tag">{opp.tag}</span>
                <span className="opponent-num" aria-hidden="true">{opp.glyph}</span>
              </span>
              <span className="opponent-name">{opp.name}</span>
              <span className="opponent-line">{opp.line}</span>
              {active ? <span className="opponent-check" aria-hidden="true">✓</span> : null}
            </button>
          );
        })}
      </div>

      <div className="language-block">
        <h2 className="ui-label" id="language-heading">Language · भाषा · மொழி</h2>
        <div className="lang-grid" role="group" aria-labelledby="language-heading">
          {LANGUAGES.map((lang) => {
            const active = languageCode === lang.value;
            return (
              <button
                key={lang.value}
                type="button"
                className="lang-tile"
                aria-pressed={active}
                aria-label={`${lang.label} (${lang.native})`}
                onClick={() => { onLanguage(lang.value); }}
              >
                <span className="lang-native" lang={lang.value}>{lang.native}</span>
                <span className="lang-label">{lang.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {onContinue ? (
        <div className="entry-actions">
          <Button label={continueLabel} arrow onClick={onContinue} />
        </div>
      ) : null}
    </section>
  );
}
