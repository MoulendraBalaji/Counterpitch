import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { Difficulty, LanguageCode, ScenarioKind, TurnResponse, TurnStage } from "./schemas/api";
import { ApiClientError, bootstrapSession, resetSession, sendAudio, sendTurn } from "./services/api";
import { useTheme } from "./hooks/useTheme";
import { useRecorder } from "./hooks/useRecorder";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { OrbCanvas } from "./components/OrbCanvas";
import { AudioPlayer } from "./components/AudioPlayer";
import { TopBar } from "./components/TopBar";
import { OpponentPicker } from "./components/OpponentPicker";
import { GuidedRun } from "./components/GuidedRun";
import { CountdownRing } from "./components/CountdownRing";
import { TurnTracker } from "./components/TurnTracker";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  HintDrawer,
  LanguagePicker,
  MicButton,
  ScenarioTabs,
  Scorecard,
  Skeleton,
  Toast,
  TranscriptBubble,
  TugBar,
  type ComponentState,
} from "./components/ui";

const SCENARIOS: ReadonlyArray<{ value: ScenarioKind; label: string }> = [
  { value: "interview", label: "Interview" },
  { value: "salary", label: "Salary talk" },
  { value: "pitch", label: "Pitch" },
];

const DIFFICULTIES: ReadonlyArray<Difficulty> = ["warm", "standard", "hard"];
const RECORD_LIMIT_MS = 28_000;
const GUIDED_KEY = "cp-guided-done";

type Phase = "guided" | "entry" | "practice";

interface Notice {
  message: string;
  state: ComponentState;
}

interface Round {
  id: number;
  response: TurnResponse;
}

function readGuidedDone(): boolean {
  try {
    return window.localStorage.getItem(GUIDED_KEY) === "1";
  } catch {
    return false;
  }
}

function markGuidedDone(): void {
  try {
    window.localStorage.setItem(GUIDED_KEY, "1");
  } catch {
    // Storage may be blocked; the guided tour remains skippable.
  }
}

export function App(): ReactElement {
  const { theme, toggleTheme } = useTheme();
  const recorder = useRecorder();
  const online = useOnlineStatus();
  const answerRef = useRef<HTMLTextAreaElement | null>(null);
  const roundIdRef = useRef(1);

  const [phase, setPhase] = useState<Phase>(() => (readGuidedDone() ? "entry" : "guided"));
  const [scenario, setScenario] = useState<ScenarioKind>("interview");
  const [pressure, setPressure] = useState(1);
  const [languageCode, setLanguageCode] = useState<LanguageCode>("en-IN");
  const [answer, setAnswer] = useState("");
  const [firstQuestion, setFirstQuestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamedStage, setStreamedStage] = useState<TurnStage | null>(null);

  useEffect(() => {
    void bootstrapSession().then((ok) => {
      if (!ok) setNotice({ message: "Could not start a session. Check your connection and reload.", state: "error" });
    });
  }, []);

  async function transcribeClip(autoStopped: boolean): Promise<void> {
    setError(null);
    setBusy(true);
    setStatus(autoStopped ? "28 seconds up — transcribing your answer…" : "Transcribing your answer…");
    try {
      const clip = await recorder.stop();
      const transcript = await sendAudio({
        languageCode,
        mimeType: clip.mimeType,
        audioBase64: clip.audioBase64,
      });
      setAnswer(transcript.transcript);
      setStatus("Got it. Review your answer, then spar.");
      setNotice({ message: "Transcript ready.", state: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not transcribe audio.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  function handleRecord(): void {
    setError(null);
    if (recorder.recording) {
      void transcribeClip(false);
      return;
    }
    void recorder.start({
      maxMs: RECORD_LIMIT_MS,
      onAutoStop: () => { void transcribeClip(true); },
    });
  }

  async function handleSubmit(ev: FormEvent): Promise<void> {
    ev.preventDefault();
    if (!answer.trim() || busy || !online) return;
    setError(null);
    setStatus("Your counterpart is thinking…");
    setBusy(true);
    setStreaming(false);
    setStreamedStage(null);
    try {
      const response = await sendTurn(
        {
          scenario,
          difficulty: DIFFICULTIES[pressure] ?? "standard",
          answer: answer.trim(),
          languageCode,
        },
        {
          onStreaming: () => { setStreaming(true); },
          onStage: (stage) => { setStreamedStage(stage); },
        },
      );
      const roundId = roundIdRef.current++;
      setRounds((prev) => [...prev.slice(-9), { id: roundId, response }]);
      setStatus(null);
      setNotice(response.audioWarning
        ? { message: response.audioWarning, state: "error" }
        : { message: "New rebuttal and score ready.", state: "success" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.message} (ref ${err.requestId})`);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setStreaming(false);
      setStreamedStage(null);
      setStatus(null);
      setBusy(false);
    }
  }

  async function handleClearSession(): Promise<void> {
    setClearing(true);
    setError(null);
    try {
      await resetSession();
      setAnswer("");
      setRounds([]);
      setStatus(null);
      await bootstrapSession();
      setConfirmOpen(false);
      setNotice({ message: "Session cleared. Ready for a fresh round.", state: "success" });
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : "Could not clear the session.");
    } finally {
      setClearing(false);
    }
  }

  function finishGuided(question: string): void {
    markGuidedDone();
    setFirstQuestion(question);
    setPhase("practice");
    window.setTimeout(() => { answerRef.current?.focus(); }, 0);
  }

  function skipGuided(): void {
    markGuidedDone();
    setPhase("entry");
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <div className="shell">
        <TopBar
          theme={theme}
          toggleTheme={toggleTheme}
          extra={
            <>
              <a className="icon-btn" href="/components">Components</a>
              {phase === "practice" ? (
                <Button label="Pick opponent" variant="ghost" onClick={() => { setPhase("entry"); }} />
              ) : null}
              <Button
                label="Clear session"
                variant="ghost"
                disabled={busy || !online}
                onClick={() => { setConfirmOpen(true); }}
              />
            </>
          }
        />

        {!online ? (
          <div style={{ marginTop: 14 }}>
            <Toast state="error" message="You're offline. Reconnect to spar — your last result stays visible." />
          </div>
        ) : null}
        {notice && online ? (
          <div style={{ marginTop: 14 }}>
            <Toast message={notice.message} state={notice.state} onDismiss={() => { setNotice(null); }} duration={4000} />
          </div>
        ) : null}

        <main id="main">
          {phase === "guided" ? (
            <GuidedRun
              scenario={scenario}
              onScenario={setScenario}
              languageCode={languageCode}
              onLanguage={setLanguageCode}
              onFinish={finishGuided}
              onSkip={skipGuided}
            />
          ) : null}

          {phase === "entry" ? (
            <>
              <OpponentPicker
                scenario={scenario}
                onScenario={(next) => {
                  setScenario(next);
                  setFirstQuestion(null);
                }}
                languageCode={languageCode}
                onLanguage={setLanguageCode}
                onContinue={() => { setPhase("practice"); }}
              />
              <p className="replay-guide">
                <Button label="Replay 3-step guide" variant="ghost" onClick={() => { setPhase("guided"); }} />
              </p>
            </>
          ) : null}

          {phase === "practice" ? (
            <>
              <section className="hero" aria-labelledby="hero-title">
                <div className="hero-copy">
                  <h1 id="hero-title">Practice the answer <em>before</em> the moment.</h1>
                  <p>
                    Voice sparring for interviews, salary talks, and pitches. Say your answer out loud.
                    Get a sharp, realistic rebuttal and an honest score.
                  </p>
                </div>
                <div className="orb-wrap">
                  <OrbCanvas active={recorder.recording || busy} />
                  <div className="orb-caption">
                    <span>{recorder.recording ? "Listening…" : busy ? "Sparring…" : "Ready when you are"}</span>
                    <span>1h private session</span>
                  </div>
                </div>
              </section>

              <TurnTracker waiting={busy} streaming={streaming} streamedStage={streamedStage} />

              <form className="grid" onSubmit={(ev) => { void handleSubmit(ev); }} aria-busy={busy}>
                <section className="panel" aria-label="Your answer">
                  <span className="field-label">Scenario</span>
                  <ScenarioTabs
                    options={SCENARIOS}
                    value={scenario}
                    onChange={(next) => {
                      setScenario(next);
                      setFirstQuestion(null);
                    }}
                    disabled={busy || !online || recorder.recording}
                  />

                  <div style={{ marginTop: 16 }}>
                    <TugBar value={pressure} onChange={setPressure} disabled={busy || !online} />
                  </div>

                  <div style={{ marginTop: 10 }}>
                    <LanguagePicker value={languageCode} onChange={setLanguageCode} disabled={busy || !online || recorder.recording} />
                  </div>

                  <label className="field-label" htmlFor="answer" style={{ marginTop: 16 }}>Your answer</label>
                  <textarea
                    id="answer"
                    ref={answerRef}
                    className="answer"
                    value={answer}
                    maxLength={1200}
                    placeholder="Speak with the record button, or type what you would say…"
                    disabled={busy || !online}
                    onChange={(ev) => { setAnswer(ev.target.value); }}
                  />

                  <div style={{ marginTop: 12 }}>
                    <HintDrawer title={firstQuestion ? "Your first question" : "Need a starting point?"} defaultOpen={Boolean(firstQuestion)}>
                      {firstQuestion ?? "Lead with one concrete outcome, name the trade-off you handled, and keep it under 90 seconds."}
                    </HintDrawer>
                  </div>

                  <div className="actions">
                    <div className="mic-action">
                      <CountdownRing
                        active={recorder.recording}
                        durationSec={RECORD_LIMIT_MS / 1000}
                        secondsRemaining={Math.max(0, (RECORD_LIMIT_MS - recorder.elapsedMs) / 1000)}
                      >
                        <MicButton
                          round
                          recording={recorder.recording}
                          disabled={!recorder.supported || busy || !online}
                          error={Boolean(recorder.error)}
                          onClick={(ev) => { ev.preventDefault(); handleRecord(); }}
                        />
                      </CountdownRing>
                      <span className="mic-caption" aria-hidden="true">
                        {recorder.recording ? "Stop & transcribe" : "Record answer"}
                      </span>
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      label="Spar with me"
                      loading={busy && !recorder.recording}
                      success={rounds.length > 0 && !busy}
                      disabled={busy || !answer.trim() || !online}
                    />
                  </div>
                  <div className="status-slot" aria-live="polite">
                    {status ? <p className="status" role="status">{status}</p> : null}
                    {recorder.error ? <p className="alert" role="alert">{recorder.error}</p> : null}
                    {error ? <p className="alert" role="alert">{error}</p> : null}
                    {!online ? <p className="status">Editing is paused while offline; your draft is kept.</p> : null}
                  </div>
                </section>

                <section className="panel" aria-label="Coach feedback" aria-live="polite">
                  <h2>Your counterpart</h2>
                  {rounds.length > 0 ? (
                    <div className="rounds">
                      {rounds.map((round, i) => (
                        <article className="round-card" key={round.id} data-round={i + 1}>
                          <p className="ui-label">Turn {String(i + 1)}</p>
                          <div className="bubble-stack">
                            <TranscriptBubble role="user" label="Your answer" text={round.response.transcript} />
                            <TranscriptBubble role="coach" label="Rebuttal" text={round.response.rebuttal} />
                          </div>
                          {round.response.coaching ? <p className="coaching">{round.response.coaching}</p> : null}
                          <div style={{ marginTop: 16 }}>
                            <Scorecard score={round.response.score} state="success" />
                          </div>
                          {round.response.audioBase64 && round.response.audioMime ? (
                            <AudioPlayer audioBase64={round.response.audioBase64} mime={round.response.audioMime} />
                          ) : (
                            <p className="status" role="status">
                              {round.response.audioWarning ?? "Audio narration is unavailable for this turn."}
                            </p>
                          )}
                        </article>
                      ))}
                    </div>
                  ) : null}
                  {busy ? (
                    <div style={{ marginTop: 14 }}>
                      <p className="status" role="status">Sparring… preparing your rebuttal and score.</p>
                      <div style={{ marginTop: 14 }}>
                        <Skeleton lines={4} height={16} label="Preparing your rebuttal" />
                      </div>
                    </div>
                  ) : rounds.length === 0 ? (
                    <div style={{ marginTop: 14 }}>
                      <EmptyState
                        title="Ready to spar?"
                        description="Pick a scenario, give your answer, and get a direct rebuttal plus a score across clarity, evidence, empathy, and brevity. Your session lives in Redis for one hour."
                        action={
                          <Button
                            label="Focus your answer"
                            variant="secondary"
                            disabled={!online}
                            onClick={() => { answerRef.current?.focus(); }}
                          />
                        }
                      />
                    </div>
                  ) : null}
                </section>
              </form>

              <p className="footer-note">
                CounterPitch · Sarvam hackathon · Practice only — feedback is not a guarantee of outcome.
              </p>
            </>
          ) : null}
        </main>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Clear this session?"
        description="Your conversation and scores will be removed from Redis. This cannot be undone."
        confirmLabel="Clear session"
        loading={clearing}
        onCancel={() => { setConfirmOpen(false); }}
        onConfirm={() => { void handleClearSession(); }}
      />
    </>
  );
}
