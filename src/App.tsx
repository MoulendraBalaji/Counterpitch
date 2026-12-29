import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  BULBUL_SPEAKERS,
  type BulbulSpeaker,
  type Difficulty,
  type HintResponse,
  type LanguageCode,
  type ScenarioKind,
  type SttMode,
  type TurnResponse,
  type TurnStage,
} from "./schemas/api";
import { LANGUAGES } from "./schemas/languages";
import {
  ApiClientError,
  bootstrapSession,
  fetchHealth,
  fetchHint,
  parseDocumentPdf,
  resetSession,
  sendAudio,
  sendTurn,
  startRound,
  type SarvamHealthInfo,
} from "./services/api";
import { useTheme } from "./hooks/useTheme";
import { useRecorder } from "./hooks/useRecorder";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { TopBar } from "./components/TopBar";
import { LandingPage } from "./components/LandingPage";
import { GuidedRun } from "./components/GuidedRun";
import { QuestionCard } from "./components/QuestionCard";
import type { OrbState } from "./components/OrbCanvas";
import { CountdownRing } from "./components/CountdownRing";
import { TurnTracker } from "./components/TurnTracker";
import { WaveformVisualizer } from "./components/WaveformVisualizer";
import { RecordingTimerBar } from "./components/RecordingTimerBar";
import { InlineErrorBanner } from "./components/InlineErrorBanner";
import { LiveTranscriptPreview } from "./components/LiveTranscriptPreview";
import { ScoreRadarChart } from "./components/ScoreRadarChart";
import { MetricBarGroup } from "./components/MetricBarGroup";
import { RebuttalAudioPlayer } from "./components/RebuttalAudioPlayer";
import { AnswerDiffHighlighter } from "./components/AnswerDiffHighlighter";
import { OpponentPersonaBadge } from "./components/OpponentPersonaBadge";
import { SparringTurnTimeline } from "./components/SparringTurnTimeline";
import { SessionExpiryPill } from "./components/SessionExpiryPill";
import { EmptyStatePromptCard } from "./components/EmptyStatePromptCard";
import { SessionSummaryModal } from "./components/SessionSummaryModal";
import { getLowestSkill } from "./utils/coachingFocus";
import { RoundProgress } from "./components/RoundProgress";
import { ScoreTrend } from "./components/ScoreTrend";
import { RetryCompare } from "./components/RetryCompare";
import { ShortcutsHelp } from "./components/ShortcutsHelp";
import {
  Button,
  ConfirmDialog,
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
const DIFF_LABEL: Record<Difficulty, string> = { warm: "Warm", standard: "Standard", hard: "Hard" };
const PACE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.9, label: "0.9×" },
  { value: 1.0, label: "1.0×" },
  { value: 1.1, label: "1.1×" },
];
const MAX_PDF_BYTES = 3_145_728;
const RECORD_LIMIT_MS = 28_000;
const GUIDED_KEY = "cp-guided-done";

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function formatSpeakerLabel(name: BulbulSpeaker): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

type Phase = "guided" | "entry" | "practice";
type FeedbackTab = "reply" | "scores" | "compare";

interface Notice {
  message: string;
  state: ComponentState;
}

interface Round {
  id: number;
  response: TurnResponse;
}

interface ErrorState {
  message: string;
  requestId: string | null;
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
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const roundIdRef = useRef(1);
  const startSeqRef = useRef(0);
  const questionAudioKeyRef = useRef(1);
  const roundKeyRef = useRef<string | null>(null);
  const speakingLevelRef = useRef(0);

  const [phase, setPhase] = useState<Phase>(() => (readGuidedDone() ? "entry" : "guided"));
  const [speaking, setSpeaking] = useState(false);
  const [scenario, setScenario] = useState<ScenarioKind>("interview");
  const [pressure, setPressure] = useState(1);
  const [languageCode, setLanguageCode] = useState<LanguageCode>("en-IN");
  const [answer, setAnswer] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState<string | null>(null);
  const [questionNumber, setQuestionNumber] = useState(1);
  const [questionAudio, setQuestionAudio] = useState<{ base64: string; mime: string; key: number } | null>(null);
  const [questionAudioWarning, setQuestionAudioWarning] = useState<string | null>(null);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [questionSource, setQuestionSource] = useState<"opening" | "follow-up">("opening");
  const [startingRound, setStartingRound] = useState(false);
  const [jobDescription, setJobDescription] = useState("");
  const [sttMode, setSttMode] = useState<SttMode>("transcribe");
  const [speaker, setSpeaker] = useState<BulbulSpeaker>("shubh");
  const [pace, setPace] = useState<number>(1.0);
  const [importingPdf, setImportingPdf] = useState(false);
  const [sarvamHealth, setSarvamHealth] = useState<SarvamHealthInfo | null>(null);
  const [retryMode, setRetryMode] = useState(false);
  const [hintLoading, setHintLoading] = useState(false);
  const [translatedHint, setTranslatedHint] = useState<HintResponse | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [goalOpenedOnce, setGoalOpenedOnce] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [feedbackTab, setFeedbackTab] = useState<FeedbackTab>("reply");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamedStage, setStreamedStage] = useState<TurnStage | null>(null);
  const [sessionCreatedAt, setSessionCreatedAt] = useState<number | null>(null);

  const currentDifficulty = DIFFICULTIES[pressure] ?? "standard";
  const scenarioLabel = SCENARIOS.find((s) => s.value === scenario)?.label ?? scenario;
  const languageLabel = LANGUAGES.find((l) => l.value === languageCode)?.label ?? languageCode;
  const orbState: OrbState = recorder.recording
    ? "listening"
    : busy || startingRound
      ? "thinking"
      : speaking
        ? "speaking"
        : "idle";

  const handleSpeakingChange = useCallback((isSpeaking: boolean, level: number): void => {
    speakingLevelRef.current = isSpeaking ? level : 0;
    setSpeaking((prev) => (prev === isSpeaking ? prev : isSpeaking));
  }, []);

  const initSession = useCallback(async (opts?: { showError?: boolean }): Promise<boolean> => {
    const res = await bootstrapSession();
    if (res.ok) {
      setSessionCreatedAt(res.createdAt);
      setSessionReady(true);
      setSessionError(null);
      return true;
    }
    setSessionReady(false);
    setSessionError("Could not start a session. Check your connection and try again.");
    if (opts?.showError) {
      setQuestionError("Could not start a session. Check your connection and try again.");
    }
    return false;
  }, []);

  // Bootstrap quietly on mount; retry once silently after 2.5s. Never flash an error on landing.
  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    void bootstrapSession().then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setSessionCreatedAt(res.createdAt);
        setSessionReady(true);
        setSessionError(null);
        return;
      }
      setSessionError("Could not start a session. Check your connection and try again.");
      retryTimer = window.setTimeout(() => {
        if (cancelled) return;
        void bootstrapSession().then((retryRes) => {
          if (cancelled) return;
          if (retryRes.ok) {
            setSessionCreatedAt(retryRes.createdAt);
            setSessionReady(true);
            setSessionError(null);
          }
        });
      }, 2500);
    });
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    if (!settingsOpen || sarvamHealth) return;
    let active = true;
    void fetchHealth().then((info) => {
      if (active && info) setSarvamHealth(info);
    });
    return () => { active = false; };
  }, [settingsOpen, sarvamHealth]);

  const loadOpeningQuestion = useCallback(async (opts: {
    scenario: ScenarioKind;
    difficulty: Difficulty;
    languageCode: LanguageCode;
    mode?: "pick" | "generate";
    jobDescription?: string;
  }): Promise<void> => {
    if (!online) return;
    const seq = ++startSeqRef.current;
    setStartingRound(true);
    setQuestionAudioWarning(null);
    setQuestionError(null);
    setTranslatedHint(null);
    setRetryMode(false);
    try {
      const jd = (opts.jobDescription ?? jobDescription).trim();
      const started = await startRound({
        ...opts,
        jobDescription: jd.length > 0 ? jd : undefined,
        speaker,
        pace,
      });
      if (seq !== startSeqRef.current) return;
      setCurrentQuestion(started.question);
      setQuestionError(null);
      setQuestionSource("opening");
      if (started.audioBase64 && started.audioMime) {
        setQuestionAudio({
          base64: started.audioBase64,
          mime: started.audioMime,
          key: questionAudioKeyRef.current++,
        });
      } else {
        setQuestionAudio(null);
      }
      setQuestionAudioWarning(started.audioWarning);
    } catch (err) {
      if (seq !== startSeqRef.current) return;
      setQuestionAudio(null);
      const msg = err instanceof ApiClientError
        ? err.message
        : "Could not load the opening question. Check your connection and try again.";
      setQuestionError(msg);
      setQuestionAudioWarning(null);
    } finally {
      if (seq === startSeqRef.current) setStartingRound(false);
    }
  }, [online, jobDescription, speaker, pace]);

  const handleRequestHint = useCallback(async (): Promise<void> => {
    if (hintLoading || !online) return;
    setHintLoading(true);
    setError(null);
    try {
      const tip = await fetchHint({
        scenario,
        difficulty: currentDifficulty,
        languageCode,
        question: currentQuestion ?? undefined,
        speaker,
        pace,
      });
      setTranslatedHint(tip);
      setNotice(tip.audioWarning
        ? { message: tip.audioWarning, state: "error" }
        : { message: tip.translated ? "Translated hint ready." : "Hint ready.", state: "success" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, requestId: err.requestId });
      } else {
        setError({ message: "Could not load hint right now.", requestId: null });
      }
    } finally {
      setHintLoading(false);
    }
  }, [hintLoading, online, scenario, currentDifficulty, languageCode, currentQuestion, speaker, pace]);

  // Always land at the top when switching between guided, entry, and practice phases.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [phase]);

  // Fetch and play the server-chosen opening question whenever a round starts in practice mode.
  useEffect(() => {
    if (phase !== "practice" || !sessionReady || !online) return;
    const key = `${scenario}:${languageCode}`;
    if (roundKeyRef.current === key) return;
    roundKeyRef.current = key;
    void loadOpeningQuestion({
      scenario,
      difficulty: currentDifficulty,
      languageCode,
    });
  }, [phase, sessionReady, online, scenario, languageCode, currentDifficulty, loadOpeningQuestion]);

  async function transcribeClip(autoStopped: boolean): Promise<void> {
    setError(null);
    setBusy(true);
    setTranscribing(true);
    setStatus(autoStopped ? "28 seconds up — transcribing your answer…" : "Transcribing your answer…");
    try {
      const clip = await recorder.stop();
      const transcript = await sendAudio({
        languageCode,
        mimeType: clip.mimeType,
        audioBase64: clip.audioBase64,
        sttMode,
      });
      setAnswer(transcript.transcript);
      setStatus("Got it. Review your answer, then spar.");
      setNotice({ message: "Transcript ready.", state: "success" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, requestId: err.requestId });
      } else {
        setError({
          message: err instanceof Error ? err.message : "Could not transcribe audio.",
          requestId: null,
        });
      }
      setStatus(null);
    } finally {
      setTranscribing(false);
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

  async function handlePdfImport(file: File | null): Promise<void> {
    if (!file || importingPdf || !online) return;
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setNotice({ message: "Please select a PDF file.", state: "error" });
      return;
    }
    if (file.size === 0 || file.size > MAX_PDF_BYTES) {
      setNotice({ message: "PDF must be smaller than 3 MB.", state: "error" });
      return;
    }
    setImportingPdf(true);
    setError(null);
    try {
      const pdfBase64 = arrayBufferToBase64(await file.arrayBuffer());
      let result = await parseDocumentPdf({ languageCode, pdfBase64 });
      let attempts = 0;
      while (result.status === "processing" && attempts < 3) {
        attempts += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        result = await parseDocumentPdf({ languageCode, jobId: result.jobId });
      }
      if (result.status !== "completed" || !result.text.trim()) {
        setNotice({ message: "PDF is still processing. Try again in a moment.", state: "default" });
        return;
      }
      setJobDescription(result.text.trim().slice(0, 2000));
      setNotice({ message: "PDF parsed with Document AI.", state: "success" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setNotice({ message: err.message, state: "error" });
      } else {
        setNotice({ message: "Could not import PDF right now.", state: "error" });
      }
    } finally {
      setImportingPdf(false);
      if (pdfInputRef.current) pdfInputRef.current.value = "";
    }
  }

  async function submitAnswer(): Promise<void> {
    if (!answer.trim() || busy || !online) return;
    setError(null);
    setStatus("Your counterpart is thinking…");
    setBusy(true);
    setStreaming(false);
    setStreamedStage(null);
    try {
      const jd = jobDescription.trim();
      const response = await sendTurn(
        {
          scenario,
          difficulty: currentDifficulty,
          answer: answer.trim(),
          languageCode,
          jobDescription: jd.length > 0 ? jd : undefined,
          retry: retryMode || undefined,
          speaker,
          pace,
        },
        {
          onStreaming: () => { setStreaming(true); },
          onStage: (stage) => { setStreamedStage(stage); },
        },
      );
      const roundId = roundIdRef.current++;
      const nextCount = Math.min(10, rounds.length + 1);
      setRounds((prev) => [...prev.slice(-9), { id: roundId, response }]);
      setSelectedRoundId(roundId);
      setFeedbackTab(response.isRetry ? "compare" : "reply");
      setTranslatedHint(null);
      if (response.isRetry) {
        setRetryMode(false);
      } else if (response.nextQuestion) {
        setCurrentQuestion(response.nextQuestion);
        setQuestionNumber((n) => n + 1);
        setQuestionSource("follow-up");
        // Avoid auto-playing two players simultaneously; latest round card holds the rebuttal audio.
        setQuestionAudio(null);
        setQuestionAudioWarning(null);
      }
      if (!goalOpenedOnce && nextCount >= 5) {
        setGoalOpenedOnce(true);
        setSummaryOpen(true);
      }
      setStatus(null);
      setNotice(response.audioWarning
        ? { message: response.audioWarning, state: "error" }
        : { message: "New rebuttal and score ready.", state: "success" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, requestId: err.requestId });
      } else {
        setError({ message: "Something went wrong. Please try again.", requestId: null });
      }
    } finally {
      setStreaming(false);
      setStreamedStage(null);
      setStatus(null);
      setBusy(false);
    }
  }

  // Keyboard shortcuts: R to record/stop (ignored while typing), Ctrl/Cmd+Enter to send.
  const handleRecordRef = useRef(handleRecord);
  handleRecordRef.current = handleRecord;
  const submitAnswerRef = useRef(submitAnswer);
  submitAnswerRef.current = submitAnswer;

  useEffect(() => {
    if (phase !== "practice") return;
    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        void submitAnswerRef.current();
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key.toLowerCase() !== "r") return;
      const target = ev.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (summaryOpen || confirmOpen || shortcutsOpen) return;
      ev.preventDefault();
      handleRecordRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [phase, summaryOpen, confirmOpen, shortcutsOpen]);

  async function handleSubmit(ev: FormEvent): Promise<void> {
    ev.preventDefault();
    await submitAnswer();
  }

  function startRetryQuestion(q?: string): void {
    if (q) setCurrentQuestion(q);
    setRetryMode(true);
    setQuestionAudio(null);
    setAnswer("");
    answerRef.current?.focus();
    setNotice({ message: "Retry mode active — answer the same question again to compare scores.", state: "default" });
  }

  async function handleClearSession(): Promise<void> {
    setClearing(true);
    setError(null);
    try {
      await resetSession();
      setAnswer("");
      setRounds([]);
      setSelectedRoundId(null);
      setFeedbackTab("reply");
      setCurrentQuestion(null);
      setQuestionNumber(1);
      setRetryMode(false);
      setTranslatedHint(null);
      setGoalOpenedOnce(false);
      setQuestionAudio(null);
      setQuestionAudioWarning(null);
      setQuestionSource("opening");
      roundKeyRef.current = null;
      setStatus(null);
      setSummaryOpen(false);
      const fresh = await bootstrapSession();
      setSessionCreatedAt(fresh.ok ? fresh.createdAt : null);
      setSessionReady(fresh.ok);
      setConfirmOpen(false);
      setNotice({ message: "Session cleared. Ready for a fresh round.", state: "success" });
    } catch (err) {
      setConfirmOpen(false);
      setError({
        message: err instanceof Error ? err.message : "Could not clear the session.",
        requestId: null,
      });
    } finally {
      setClearing(false);
    }
  }

  function finishGuided(question: string): void {
    markGuidedDone();
    setCurrentQuestion(question);
    setQuestionSource("opening");
    roundKeyRef.current = null;
    setPhase("practice");
    window.setTimeout(() => { answerRef.current?.focus(); }, 0);
  }

  function skipGuided(): void {
    markGuidedDone();
    setPhase("entry");
  }

  const selectedIndex = rounds.length > 0
    ? Math.max(0, rounds.findIndex((r) => r.id === selectedRoundId))
    : -1;
  const activeRound = selectedIndex >= 0 ? rounds[selectedIndex] : null;
  const previousRound = selectedIndex > 0 ? rounds[selectedIndex - 1] : null;

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <div className={phase === "practice" ? "shell shell--workspace" : "shell"}>
        {phase !== "entry" ? (
          <TopBar
            compact={phase === "practice"}
            theme={theme}
            toggleTheme={toggleTheme}
            lead={phase === "practice" ? (
              <OpponentPersonaBadge
                scenario={scenario}
                difficulty={currentDifficulty}
                languageCode={languageCode}
                onSwitch={() => { setPhase("entry"); }}
              />
            ) : null}
            extra={<SessionExpiryPill createdAt={sessionCreatedAt} />}
            onSummary={phase === "practice" ? () => { setSummaryOpen(true); } : undefined}
            onShortcuts={phase === "practice" ? () => { setShortcutsOpen(true); } : undefined}
            onPickOpponent={phase === "practice" ? () => { setPhase("entry"); } : undefined}
            onClearSession={() => { setConfirmOpen(true); }}
            clearDisabled={busy || !online}
          />
        ) : null}

        {!online ? (
          <div className="banner-slot">
            <Toast state="error" message="You're offline. Reconnect to spar — your last result stays visible." />
          </div>
        ) : null}
        {notice && online ? (
          <div className="banner-slot">
            <Toast message={notice.message} state={notice.state} onDismiss={() => { setNotice(null); }} duration={4000} />
          </div>
        ) : null}

        <main
          id="main"
          key={phase}
          className={phase === "practice" ? "workspace-main phase-enter" : "phase-enter"}
        >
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
            <LandingPage
              scenario={scenario}
              onScenario={(next) => {
                setScenario(next);
                setCurrentQuestion(null);
                setQuestionAudio(null);
                roundKeyRef.current = null;
              }}
              languageCode={languageCode}
              onLanguage={(next) => {
                setLanguageCode(next);
                setQuestionAudio(null);
                roundKeyRef.current = null;
              }}
              theme={theme}
              toggleTheme={toggleTheme}
              onStart={() => {
                setPhase("practice");
                if (!sessionReady && sessionError) {
                  setQuestionError(sessionError);
                }
              }}
              onReplayGuide={() => { setPhase("guided"); }}
              onClearSession={() => { setConfirmOpen(true); }}
            />
          ) : null}

          {phase === "practice" ? (
            <>
              <h1 id="hero-title" className="sr-only">Practice the answer <em>before</em> the moment.</h1>

              <div className="workspace-top-strip">
                <div className="workspace-progress-row">
                  <TurnTracker waiting={busy} streaming={streaming} streamedStage={streamedStage} />
                  <button
                    type="button"
                    className="round-settings-toggle"
                    aria-expanded={settingsOpen}
                    aria-controls="round-settings-panel"
                    onClick={() => { setSettingsOpen((prev) => !prev); }}
                  >
                    <span>Round settings</span>
                    <span className="round-settings-meta">
                      {scenarioLabel} · {DIFF_LABEL[currentDifficulty]} · {languageLabel}
                    </span>
                    <span aria-hidden="true" className="round-settings-chevron">
                      {settingsOpen ? "▴" : "▾"}
                    </span>
                  </button>
                </div>

                {settingsOpen ? (
                  <div id="round-settings-panel" className="round-settings-panel" role="region" aria-label="Round settings">
                    <div className="round-settings-item">
                      <span className="field-label">Scenario</span>
                      <ScenarioTabs
                        options={SCENARIOS}
                        value={scenario}
                        onChange={(next) => {
                          setScenario(next);
                          setCurrentQuestion(null);
                          setQuestionAudio(null);
                          roundKeyRef.current = null;
                        }}
                        disabled={busy || !online || recorder.recording}
                      />
                    </div>
                    <div className="round-settings-item round-settings-item--wide">
                      <TugBar value={pressure} onChange={setPressure} disabled={busy || !online} />
                    </div>
                    <div className="round-settings-item">
                      <LanguagePicker value={languageCode} onChange={setLanguageCode} disabled={busy || !online || recorder.recording} />
                    </div>
                    <div className="round-settings-item">
                      <span className="field-label" id="stt-engine-label">Speech engine</span>
                      <div className="sarvam-pill-group" role="group" aria-labelledby="stt-engine-label">
                        <button
                          type="button"
                          className="sarvam-pill-btn"
                          aria-pressed={sttMode === "transcribe"}
                          disabled={busy || !online || recorder.recording}
                          onClick={() => { setSttMode("transcribe"); }}
                        >
                          Saaras
                        </button>
                        <button
                          type="button"
                          className="sarvam-pill-btn"
                          aria-pressed={sttMode === "dictate"}
                          disabled={busy || !online || recorder.recording}
                          onClick={() => { setSttMode("dictate"); }}
                        >
                          Dictate
                        </button>
                      </div>
                    </div>
                    <div className="round-settings-item round-settings-item--wide">
                      <div className="sarvam-voice-grid">
                        <div>
                          <label className="field-label" htmlFor="bulbul-speaker">Voice (Content Studio · Bulbul)</label>
                          <select
                            id="bulbul-speaker"
                            className="sarvam-select"
                            value={speaker}
                            disabled={busy || !online}
                            onChange={(ev) => { setSpeaker(ev.target.value as BulbulSpeaker); }}
                          >
                            {BULBUL_SPEAKERS.map((name) => (
                              <option key={name} value={name}>{formatSpeakerLabel(name)}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <span className="field-label" id="bulbul-pace-label">Pace</span>
                          <div className="sarvam-pill-group" role="group" aria-labelledby="bulbul-pace-label">
                            {PACE_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                className="sarvam-pill-btn"
                                aria-pressed={pace === opt.value}
                                disabled={busy || !online}
                                onClick={() => { setPace(opt.value); }}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="round-settings-item" style={{ gridColumn: "1 / -1" }}>
                      <div className="round-settings-label-row">
                        <label className="field-label" htmlFor="job-description" style={{ marginBottom: 0 }}>
                          Optional job description (tailors questions)
                        </label>
                        <div>
                          <input
                            ref={pdfInputRef}
                            type="file"
                            accept="application/pdf,.pdf"
                            className="sr-only"
                            aria-label="Upload PDF job description"
                            onChange={(ev) => { void handlePdfImport(ev.target.files?.[0] ?? null); }}
                          />
                          <Button
                            variant="ghost"
                            label={importingPdf ? "Parsing PDF…" : "Import PDF (Document AI)"}
                            disabled={busy || !online || importingPdf}
                            onClick={() => { pdfInputRef.current?.click(); }}
                          />
                        </div>
                      </div>
                      <textarea
                        id="job-description"
                        className="jd-textarea"
                        value={jobDescription}
                        maxLength={2000}
                        placeholder="Paste a role summary or import a PDF to tailor your questions…"
                        disabled={busy || !online}
                        onChange={(ev) => { setJobDescription(ev.target.value); }}
                      />
                    </div>
                    <div className="round-settings-item" style={{ gridColumn: "1 / -1" }}>
                      <span className="field-label">Sarvam AI stack</span>
                      <div className="sarvam-stack-row" role="list" aria-label="Integrated Sarvam AI products">
                        {[
                          { name: "105B", active: true },
                          { name: "Token Factory", active: sarvamHealth?.tokenFactory ?? true },
                          { name: "Prism", active: sarvamHealth?.prism ?? true },
                          { name: "Saaras", active: true },
                          { name: "Dictate", active: sarvamHealth?.dictate ?? true },
                          { name: "Bulbul", active: true },
                          { name: "Translate", active: sarvamHealth?.translate ?? true },
                          { name: "Document AI", active: sarvamHealth?.documentAi ?? true },
                          { name: "Content Studio", active: sarvamHealth?.contentStudio ?? true },
                          { name: sarvamHealth?.voiceAgentsConfigured ? "Voice Agents" : "Voice Agents (optional)", active: Boolean(sarvamHealth?.voiceAgentsConfigured) },
                        ].map((item) => (
                          <span
                            key={item.name}
                            role="listitem"
                            className="sarvam-stack-chip"
                            data-active={item.active ? "true" : "false"}
                          >
                            {item.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="workspace-progress-row">
                  <RoundProgress
                    completed={rounds.length}
                    goal={5}
                    onOpenSummary={() => { setSummaryOpen(true); }}
                  />
                  <SparringTurnTimeline
                    entries={rounds.map((r, i) => ({
                      id: r.id,
                      turnNumber: i + 1,
                      totalScore: r.response.score.total,
                    }))}
                    selectedId={activeRound?.id ?? null}
                    onSelect={(roundId) => { setSelectedRoundId(roundId); }}
                  />
                </div>
              </div>

              <form className="workspace-grid" onSubmit={(ev) => { void handleSubmit(ev); }} aria-busy={busy}>
                <section className="panel workspace-panel workspace-panel--left" aria-label="Your answer">
                  <QuestionCard
                    question={currentQuestion}
                    questionNumber={questionNumber}
                    source={questionSource}
                    startingRound={startingRound}
                    error={questionError ?? (!sessionReady ? sessionError : null)}
                    onRetry={() => {
                      void (async () => {
                        setQuestionError(null);
                        const ready = sessionReady || await initSession({ showError: true });
                        if (ready) {
                          roundKeyRef.current = `${scenario}:${languageCode}`;
                          await loadOpeningQuestion({
                            scenario,
                            difficulty: currentDifficulty,
                            languageCode,
                          });
                        }
                      })();
                    }}
                    orbActive={recorder.recording || busy}
                    orbState={orbState}
                    speakingLevelRef={speakingLevelRef}
                    onSpeakingChange={handleSpeakingChange}
                    audio={questionAudio}
                    audioWarning={questionAudioWarning}
                    disabled={busy || !online || recorder.recording}
                    hintLoading={hintLoading}
                    onHint={() => { void handleRequestHint(); }}
                    onNewQuestion={() => {
                      setQuestionNumber((n) => n + 1);
                      void loadOpeningQuestion({
                        scenario,
                        difficulty: currentDifficulty,
                        languageCode,
                        mode: "generate",
                      });
                    }}
                  />

                  {translatedHint ? (
                    <div className="hint-card" aria-label="Translated hint">
                      <div className="summary-modal-head" style={{ alignItems: "center" }}>
                        <span className="ui-label" style={{ margin: 0 }}>
                          {translatedHint.translated ? `Hint (${translatedHint.languageCode})` : "Hint"}
                        </span>
                        <Button label="Dismiss" variant="ghost" onClick={() => { setTranslatedHint(null); }} />
                      </div>
                      <p className="coaching" style={{ margin: "6px 0 0" }}>{translatedHint.tip}</p>
                      {translatedHint.audioBase64 && translatedHint.audioMime ? (
                        <RebuttalAudioPlayer
                          audioBase64={translatedHint.audioBase64}
                          mime={translatedHint.audioMime}
                          label="Hear the hint"
                          onSpeakingChange={handleSpeakingChange}
                        />
                      ) : translatedHint.audioWarning ? (
                        <p className="status" role="status">{translatedHint.audioWarning}</p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="transcript-box">
                    <label className="field-label" htmlFor="answer" style={{ marginBottom: 4 }}>Your answer</label>
                    {retryMode ? (
                      <div className="retry-banner" role="status">
                        <span>Retrying current question to compare scores.</span>
                        <button
                          type="button"
                          className="live-preview-clear"
                          style={{ margin: 0 }}
                          onClick={() => { setRetryMode(false); }}
                        >
                          Cancel retry
                        </button>
                      </div>
                    ) : null}
                    <textarea
                      id="answer"
                      ref={answerRef}
                      className="answer answer--compact"
                      value={answer}
                      maxLength={1200}
                      placeholder="Speak with the mic button, or type what you would say…"
                      disabled={busy || !online}
                      onChange={(ev) => { setAnswer(ev.target.value); }}
                    />
                    <LiveTranscriptPreview
                      folded
                      recording={recorder.recording}
                      transcribing={transcribing}
                      text={answer}
                      onClear={() => {
                        setAnswer("");
                        answerRef.current?.focus();
                      }}
                    />
                    <div className="audio-meters-row">
                      <WaveformVisualizer active={recorder.recording} />
                      <RecordingTimerBar active={recorder.recording} elapsedMs={recorder.elapsedMs} maxMs={RECORD_LIMIT_MS} />
                    </div>
                  </div>

                  <div className="mic-bar" role="region" aria-label="Record and send answer">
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
                        {recorder.recording ? "Stop" : "Record"}
                      </span>
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      label="Spar with me"
                      arrow
                      loading={busy && !recorder.recording}
                      success={rounds.length > 0 && !busy}
                      disabled={busy || !answer.trim() || !online}
                    />
                  </div>

                  <div className="status-slot" aria-live="polite">
                    {status ? <p className="status" role="status">{status}</p> : null}
                    {recorder.error ? (
                      <InlineErrorBanner message={recorder.error} />
                    ) : null}
                    {error ? (
                      <InlineErrorBanner
                        message={error.message}
                        requestId={error.requestId}
                        onRetry={answer.trim() && online && !busy ? () => { void submitAnswer(); } : undefined}
                        onDismiss={() => { setError(null); }}
                      />
                    ) : null}
                    {!online ? <p className="status">Editing is paused while offline; your draft is kept.</p> : null}
                  </div>

                  <div className="left-extras">
                    <EmptyStatePromptCard
                      scenario={scenario}
                      disabled={!online || busy}
                      onUsePrompt={(prompt) => {
                        setAnswer(prompt);
                        answerRef.current?.focus();
                      }}
                      onFocusAnswer={() => { answerRef.current?.focus(); }}
                    />
                  </div>
                </section>

                <section className="panel workspace-panel workspace-panel--right" aria-label="Coach feedback" aria-live="polite">
                  <div className="feedback-head">
                    <div>
                      <h2>Your counterpart</h2>
                      {activeRound ? (
                        <p className="feedback-sub">Turn {String(selectedIndex + 1)} of {String(rounds.length)}</p>
                      ) : null}
                    </div>
                    {activeRound ? (
                      <div className="turn-tabs" role="tablist" aria-label="Turn feedback view">
                        <span
                          className="turn-tabs-indicator"
                          aria-hidden="true"
                          style={{
                            transform: `translateX(${String(feedbackTab === "reply" ? 0 : feedbackTab === "scores" ? 100 : 200)}%)`,
                          }}
                        />
                        {([
                          { id: "reply", label: "Reply" },
                          { id: "scores", label: "Scores" },
                          { id: "compare", label: "Compare" },
                        ] as const).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            className="turn-tab"
                            aria-selected={feedbackTab === tab.id}
                            onClick={() => { setFeedbackTab(tab.id); }}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {busy ? (
                    <div className="feedback-body">
                      <p className="status" role="status">Sparring… preparing your rebuttal and score.</p>
                      <div style={{ marginTop: 12 }}>
                        <Skeleton lines={4} height={16} label="Preparing your rebuttal" />
                      </div>
                    </div>
                  ) : activeRound ? (
                    <article
                      className="round-card feedback-body"
                      key={`${String(activeRound.id)}-${feedbackTab}`}
                      data-round={selectedIndex + 1}
                    >
                      {feedbackTab === "reply" ? (
                        <div className="tabpanel-fade" role="tabpanel" aria-label="Reply">
                          <p className="ui-label">Turn {String(selectedIndex + 1)}{activeRound.response.isRetry ? " · Retry" : ""}</p>
                          {activeRound.response.question ? (
                            <p className="round-question-ref">Q: {activeRound.response.question}</p>
                          ) : null}
                          {activeRound.response.prism ? (
                            <div className="prism-pill-row" aria-label="Sarvam Prism check">
                              <span
                                className="prism-pill"
                                data-answered={activeRound.response.prism.answered ? "yes" : "no"}
                              >
                                Answered: {activeRound.response.prism.answered ? "yes" : "no"}
                              </span>
                              <span className="prism-meta">
                                Clarity {activeRound.response.prism.clarityScore.toFixed(1)}/5 · Directness {activeRound.response.prism.directnessScore.toFixed(1)}/5
                              </span>
                              {!activeRound.response.prism.answered ? (
                                <p className="prism-cap-note" role="status">
                                  Total capped at 10/20 because this answer did not directly address the question.
                                </p>
                              ) : null}
                            </div>
                          ) : null}
                          <div className="bubble-stack">
                            <TranscriptBubble role="user" label="Your answer" text={activeRound.response.transcript} />
                            <TranscriptBubble role="coach" label="Rebuttal" text={activeRound.response.rebuttal} />
                          </div>
                          {activeRound.response.coaching ? <p className="coaching">{activeRound.response.coaching}</p> : null}
                          {(() => {
                            const lowest = getLowestSkill(activeRound.response.score);
                            return (
                              <div className="fix-next-card" role="note" aria-label="One thing to fix next">
                                <span className="ui-label" style={{ margin: 0 }}>
                                  Fix next · {lowest.label} ({String(lowest.value)}/5)
                                </span>
                                <p>{lowest.fixNext}</p>
                              </div>
                            );
                          })()}
                          {activeRound.response.audioBase64 && activeRound.response.audioMime ? (
                            <RebuttalAudioPlayer
                              audioBase64={activeRound.response.audioBase64}
                              mime={activeRound.response.audioMime}
                              onSpeakingChange={handleSpeakingChange}
                            />
                          ) : (
                            <p className="status" role="status">
                              {activeRound.response.audioWarning ?? "Audio narration is unavailable for this turn."}
                            </p>
                          )}
                          <div className="retry-action-block">
                            {activeRound.response.score.total < 12 ? (
                              <p className="retry-nudge">
                                Score under 12/20 — retry this question to compare before and after.
                              </p>
                            ) : null}
                            <Button
                              label="Retry this question"
                              variant={activeRound.response.score.total < 12 ? "primary" : "secondary"}
                              arrow={activeRound.response.score.total < 12}
                              disabled={!online}
                              onClick={() => { startRetryQuestion(activeRound.response.question); }}
                            />
                          </div>
                        </div>
                      ) : null}

                      {feedbackTab === "scores" ? (
                        <div className="tabpanel-fade" role="tabpanel" aria-label="Scores">
                          <Scorecard score={activeRound.response.score} state="success" />
                          <div className="round-analytics">
                            <ScoreRadarChart
                              values={{
                                clarity: activeRound.response.score.clarity,
                                evidence: activeRound.response.score.evidence,
                                empathy: activeRound.response.score.empathy,
                                brevity: activeRound.response.score.brevity,
                              }}
                              label={`Turn ${String(selectedIndex + 1)} score balance`}
                            />
                            <MetricBarGroup
                              values={{
                                clarity: activeRound.response.score.clarity,
                                evidence: activeRound.response.score.evidence,
                                empathy: activeRound.response.score.empathy,
                                brevity: activeRound.response.score.brevity,
                              }}
                              label={`Turn ${String(selectedIndex + 1)} metrics`}
                            />
                          </div>
                          <div style={{ marginTop: 12 }}>
                            <ScoreTrend totals={rounds.map((r) => r.response.score.total)} />
                          </div>
                        </div>
                      ) : null}

                      {feedbackTab === "compare" ? (
                        <div className="tabpanel-fade" role="tabpanel" aria-label="Compare">
                          {previousRound ? (
                            <>
                              <RetryCompare
                                question={activeRound.response.question}
                                before={previousRound.response.score}
                                after={activeRound.response.score}
                                onRetry={() => { startRetryQuestion(activeRound.response.question); }}
                              />
                              <AnswerDiffHighlighter
                                previous={previousRound.response.transcript}
                                current={activeRound.response.transcript}
                              />
                            </>
                          ) : (
                            <RetryCompare
                              question={activeRound.response.question}
                              before={activeRound.response.score}
                              onRetry={() => { startRetryQuestion(activeRound.response.question); }}
                            />
                          )}
                        </div>
                      ) : null}
                    </article>
                  ) : (
                    <div className="feedback-empty">
                      <p className="ui-label" style={{ margin: 0 }}>Waiting for your first answer</p>
                      <p className="status" style={{ marginTop: 6 }}>
                        Once you hit <strong>Spar with me</strong>, your rebuttal, coaching, audio reply, and score breakdown appear here.
                      </p>
                    </div>
                  )}
                </section>
              </form>
            </>
          ) : null}
        </main>
      </div>

      <ShortcutsHelp open={shortcutsOpen} onClose={() => { setShortcutsOpen(false); }} />

      <SessionSummaryModal
        open={summaryOpen}
        rounds={rounds}
        onClose={() => { setSummaryOpen(false); }}
        onClearSession={() => {
          setSummaryOpen(false);
          setConfirmOpen(true);
        }}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Clear this session?"
        description="Your conversation and scores will be removed from Supabase. This cannot be undone."
        confirmLabel="Clear session"
        loading={clearing}
        onCancel={() => { setConfirmOpen(false); }}
        onConfirm={() => { void handleClearSession(); }}
      />
    </>
  );
}
