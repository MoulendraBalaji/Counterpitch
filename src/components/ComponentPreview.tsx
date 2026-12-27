import type { ReactElement, ReactNode } from "react";
import { COMPONENT_STATES, type ComponentState } from "./ui/types";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  HintDrawer,
  LanguagePicker,
  MicButton,
  Scorecard,
  ScoreMeter,
  ScenarioTabs,
  Skeleton,
  Toast,
  TranscriptBubble,
  TugBar,
} from "./ui";
import { TopBar } from "./TopBar";
import { QuestionCard } from "./QuestionCard";
import { MicCheck } from "./MicCheck";
import { RoundProgress } from "./RoundProgress";
import { ScoreTrend } from "./ScoreTrend";
import { RetryCompare } from "./RetryCompare";
import { ReportActions } from "./ReportActions";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { useTheme } from "../hooks/useTheme";
import type { ScenarioKind, Score, TurnResponse } from "../schemas/api";

const SCENARIO_OPTIONS: ReadonlyArray<{ value: ScenarioKind; label: string }> = [
  { value: "interview", label: "Interview" },
  { value: "salary", label: "Salary talk" },
  { value: "pitch", label: "Pitch" },
];

const SAMPLE_SCORE: Score = {
  clarity: 4,
  evidence: 3,
  empathy: 4,
  brevity: 5,
  total: 16,
  note: "Strong structure; add one measurable outcome.",
};

const SAMPLE_BEFORE_SCORE: Score = {
  clarity: 3,
  evidence: 2,
  empathy: 3,
  brevity: 3,
  total: 11,
  note: "Good direction; add concrete metrics.",
};

const SAMPLE_ROUNDS: ReadonlyArray<{ id: number; response: TurnResponse }> = [
  {
    id: 1,
    response: {
      requestId: "preview-1",
      question: "Walk me through a hard trade-off under a tight deadline.",
      transcript: "I cut p99 latency by 40 percent with caching.",
      rebuttal: "How did you verify cache staleness wouldn't hurt users?",
      coaching: "Name the trade-off you rejected.",
      score: SAMPLE_SCORE,
      prism: { answered: true, answeredProb: 0.88, clarityScore: 4.1, directnessScore: 3.8 },
      audioBase64: null,
      audioMime: null,
      audioWarning: null,
    },
  },
];

interface SectionProps {
  title: string;
  description: string;
  render: (state: ComponentState) => ReactNode;
}

function StateSection({ title, description, render }: SectionProps): ReactElement {
  return (
    <section className="preview-section" aria-labelledby={`preview-${title}`}>
      <div className="preview-heading">
        <h2 id={`preview-${title}`}>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="preview-states">
        {COMPONENT_STATES.map((s) => (
          <div className="preview-cell" key={s}>
            <span className="ui-label">{s}</span>
            <div className="preview-sample">{render(s)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ComponentPreview(): ReactElement {
  const { theme, toggleTheme } = useTheme();

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <div className="shell shell--wide">
        <TopBar
          theme={theme}
          toggleTheme={toggleTheme}
          extra={<a className="icon-btn" href="/">Back to app</a>}
        />
        <main id="main">
          <section className="hero hero--text" aria-labelledby="preview-title">
            <div className="hero-copy">
              <h1 id="preview-title">Component <em>preview</em></h1>
              <p>
                Every reusable surface in all eight states — default, hover, pressed, focus, loading,
                disabled, success, and error. Interactive motion runs at 150–250 ms.
              </p>
            </div>
          </section>

          <StateSection
            title="Button"
            description="Lifts on hover, squashes on press, spinner swaps label without width change, success draws a tick."
            render={(state) => <Button label="Spar with me" state={state} />}
          />

          <StateSection
            title="MicButton"
            description="Emitting rings follow voice volume (--mic-level); coral marks recording and errors."
            render={(state) => (
              <MicButton
                state={state}
                recording={state === "default" || state === "hover" || state === "pressed" || state === "focus"}
                level={0.65}
              />
            )}
          />

          <StateSection
            title="ScenarioTabs"
            description="Sliding active highlight measures the selected tab and transitions in 200 ms."
            render={(state) => (
              <ScenarioTabs
                options={SCENARIO_OPTIONS}
                value="interview"
                onChange={() => {}}
                state={state}
              />
            )}
          />

          <StateSection
            title="LanguagePicker"
            description="44 px native select with validation states and accessible label."
            render={(state) => (
              <LanguagePicker
                value="en-IN"
                onChange={() => {}}
                state={state}
                note={state === "error" ? "Choose a supported language." : undefined}
              />
            )}
          />

          <StateSection
            title="ScoreMeter"
            description="Count-up value animation (220 ms) with a fixed-height track to prevent layout shift."
            render={(state) => <ScoreMeter label="Clarity" value={4} max={5} state={state} />}
          />

          <StateSection
            title="TugBar"
            description="Pressure tug slider with a 44 px thumb and keyboard-operable range input."
            render={(state) => <TugBar value={1} onChange={() => {}} state={state} />}
          />

          <StateSection
            title="TranscriptBubble"
            description="Spring-in bubble that renders model and user text as plain text only."
            render={(state) => (
              <TranscriptBubble
                role="coach"
                label="Counterpart"
                text="What measurable result proves that claim?"
                state={state}
              />
            )}
          />

          <StateSection
            title="HintDrawer"
            description="Collapsible coaching hint using a 200 ms disclosure transition."
            render={(state) => (
              <HintDrawer
                title="Coaching hint"
                open={state === "default" || state === "hover" || state === "pressed" || state === "focus"}
                state={state}
              >
                Lead with the outcome, then the trade-off you owned.
              </HintDrawer>
            )}
          />

          <StateSection
            title="Scorecard"
            description="Composite of four ScoreMeters plus a count-up total; scores always come from the server."
            render={(state) => <Scorecard score={SAMPLE_SCORE} state={state} />}
          />

          <StateSection
            title="Toast"
            description="Live-region notification with dismiss target; coral indicates an error."
            render={(state) => (
              <Toast
                message={state === "error" ? "You're offline. Reconnect to spar." : "Session ready."}
                state={state}
              />
            )}
          />

          <StateSection
            title="Skeleton"
            description="Reserved-height shimmer placeholder; no layout shift when content arrives."
            render={(state) => <Skeleton lines={3} height={16} state={state} label="Loading feedback" />}
          />

          <StateSection
            title="ConfirmDialog"
            description="Modal surface with Escape handling, focus trap, and focus restore."
            render={(state) => (
              <div className="preview-dialog-slot">
                <ConfirmDialog
                  open
                  inline
                  title="Clear this session?"
                  description="Your conversation and scores will be removed."
                  confirmLabel="Clear session"
                  state={state}
                />
              </div>
            )}
          />

          <StateSection
            title="EmptyState"
            description="Guided starting point with optional action slot."
            render={(state) => (
              <EmptyState
                title="Ready to spar?"
                description="Record or type your answer to get a direct rebuttal."
                state={state}
              />
            )}
          />

          <StateSection
            title="QuestionCard"
            description="Deep navy stage card with question number, orb, prompt, replay audio, and hint button."
            render={(state) => (
              <QuestionCard
                question="Walk me through a hard trade-off under a tight deadline."
                questionNumber={2}
                source="follow-up"
                startingRound={state === "loading"}
                orbActive={false}
                staticOrb
                state={state}
                audio={null}
                audioWarning={state === "error" ? "Audio unavailable." : null}
                onNewQuestion={() => {}}
                onHint={() => {}}
              />
            )}
          />

          <StateSection
            title="MicCheck"
            description="Live microphone level meter with 'We can hear you' confirmation; skippable."
            render={(state) => (
              <MicCheck
                level={state === "success" ? 0.68 : state === "error" ? 0 : 0.28}
                recording={state === "hover"}
                state={state}
                error={state === "error" ? "Microphone permission denied." : null}
                onToggle={() => {}}
                onSkip={() => {}}
              />
            )}
          />

          <StateSection
            title="RoundProgress"
            description="5-question goal tracker that opens the session summary on completion."
            render={(state) => (
              <RoundProgress
                completed={state === "success" ? 5 : state === "disabled" ? 0 : 3}
                goal={5}
                state={state}
                onOpenSummary={() => {}}
              />
            )}
          />

          <StateSection
            title="ScoreTrend"
            description="Compact SVG sparkline of turn totals from existing session data."
            render={(state) => (
              <ScoreTrend totals={[10, 12, 11, 15, 16]} state={state} />
            )}
          />

          <StateSection
            title="RetryCompare"
            description="Before/after score delta for answering the same question again."
            render={(state) => (
              <RetryCompare
                question="Why should we move above the initial salary band?"
                before={SAMPLE_BEFORE_SCORE}
                after={SAMPLE_SCORE}
                state={state}
                onRetry={() => {}}
              />
            )}
          />

          <StateSection
            title="ReportActions"
            description="Copy or download the session recap as plain text with Toast feedback."
            render={(state) => (
              <ReportActions rounds={SAMPLE_ROUNDS} state={state} />
            )}
          />

          <StateSection
            title="ShortcutsHelp"
            description="Keyboard shortcuts dialog (R to record, Ctrl+Enter to send, ignored while typing)."
            render={(state) => (
              <div className="preview-dialog-slot">
                <ShortcutsHelp open inline state={state} />
              </div>
            )}
          />
        </main>
      </div>
    </>
  );
}
