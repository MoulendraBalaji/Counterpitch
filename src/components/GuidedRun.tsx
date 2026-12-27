import { useState, type ReactElement } from "react";
import type { LanguageCode, ScenarioKind } from "../schemas/api";
import { useRecorder } from "../hooks/useRecorder";
import { Button } from "./ui";
import { MicCheck } from "./MicCheck";
import { OpponentPicker } from "./OpponentPicker";

const FIRST_QUESTIONS: Record<ScenarioKind, string> = {
  interview: "Walk me through a project where you had to make a hard trade-off under a tight deadline.",
  salary: "What number are you targeting, and what evidence makes you confident in it?",
  pitch: "Why should I care about this now, and what happens if I do nothing?",
};

export interface GuidedRunProps {
  scenario: ScenarioKind;
  onScenario: (value: ScenarioKind) => void;
  languageCode: LanguageCode;
  onLanguage: (value: LanguageCode) => void;
  onFinish: (firstQuestion: string) => void;
  onSkip: () => void;
}

export function GuidedRun({
  scenario,
  onScenario,
  languageCode,
  onLanguage,
  onFinish,
  onSkip,
}: GuidedRunProps): ReactElement {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const recorder = useRecorder();

  const goToStep = (next: 1 | 2 | 3): void => {
    if (step === 2 && next !== 2 && recorder.recording) {
      void recorder.stop().catch(() => {});
    }
    setStep(next);
  };

  return (
    <section className="guided" aria-label="Guided first run">
      <div className="guided-head">
        <span className="ui-label">Guided first run · Step {String(step)} of 3</span>
        <Button
          label="Skip tour"
          variant="ghost"
          onClick={() => {
            if (recorder.recording) void recorder.stop().catch(() => {});
            onSkip();
          }}
        />
      </div>
      <ol className="guided-dots" aria-label="First run steps">
        {[
          { n: 1, label: "Pick" },
          { n: 2, label: "Mic check" },
          { n: 3, label: "First question" },
        ].map((s) => (
          <li key={s.n} data-state={step === s.n ? "active" : step > s.n ? "done" : "idle"}>
            <span aria-hidden="true">{step > s.n ? "✓" : String(s.n)}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <OpponentPicker
          scenario={scenario}
          onScenario={onScenario}
          languageCode={languageCode}
          onLanguage={onLanguage}
          onContinue={() => { goToStep(2); }}
          continueLabel="Next: mic check"
        />
      ) : null}

      {step === 2 ? (
        <div className="guided-panel">
          <p className="ui-label">Step 2 · Mic check</p>
          <h1 id="guided-step-title">Let&apos;s hear your voice.</h1>
          <p className="entry-sub">
            Say a sentence out loud. The bar and rings respond to your live volume — no audio leaves your device during this check.
          </p>
          <MicCheck
            level={recorder.level}
            recording={recorder.recording}
            supported={recorder.supported}
            error={recorder.error}
            onToggle={() => {
              if (recorder.recording) {
                void recorder.stop().catch(() => {});
              } else {
                void recorder.start();
              }
            }}
            onSkip={() => { goToStep(3); }}
          />
          <div className="guided-actions">
            <Button label="Back" variant="ghost" onClick={() => { goToStep(1); }} />
            <Button label="Next: first question" onClick={() => { goToStep(3); }} />
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="guided-panel">
          <p className="ui-label">Step 3 · First question</p>
          <h1 id="guided-step-title">Here&apos;s your opening prompt.</h1>
          <p className="entry-sub">
            Answer out loud or type it. Your counterpart will push back and score your answer.
          </p>
          <blockquote className="first-question">{FIRST_QUESTIONS[scenario]}</blockquote>
          <div className="guided-actions">
            <Button label="Back" variant="ghost" onClick={() => { goToStep(2); }} />
            <Button label="Start sparring" onClick={() => { onFinish(FIRST_QUESTIONS[scenario]); }} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
