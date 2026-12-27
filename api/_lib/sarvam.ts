import { z } from "zod";
import { getEnv, isMockMode } from "./env.js";
import { AppError } from "./errors.js";
import type { PrismEvaluation } from "../../src/schemas/api.js";

export interface SarvamTranscribeResult {
  transcript: string;
  languageCode: string;
  requestId?: string;
}

export interface SarvamChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface SarvamChatResult {
  content: string;
  requestId?: string;
}

export interface SarvamTtsResult {
  audioBase64: string;
  mime: string;
  requestId?: string;
}

export interface SarvamTranslateResult {
  translatedText: string;
  sourceLanguageCode: string;
  requestId?: string;
}

type SarvamApi = "stt" | "tts" | "chat" | "prism" | "translate" | "dictate" | "docai";

interface CircuitState {
  failures: number;
  openedAt: number | null;
}

const CIRCUIT_THRESHOLD = 4;
const CIRCUIT_OPEN_MS = 30_000;

const circuits: Record<SarvamApi, CircuitState> = {
  stt: { failures: 0, openedAt: null },
  tts: { failures: 0, openedAt: null },
  chat: { failures: 0, openedAt: null },
  prism: { failures: 0, openedAt: null },
  translate: { failures: 0, openedAt: null },
  dictate: { failures: 0, openedAt: null },
  docai: { failures: 0, openedAt: null },
};

export function resetCircuitsForTests(): void {
  (Object.keys(circuits) as SarvamApi[]).forEach((k) => {
    circuits[k] = { failures: 0, openedAt: null };
  });
}

function circuitIsOpen(api: SarvamApi): boolean {
  const c = circuits[api];
  if (c.openedAt === null) return false;
  if (Date.now() - c.openedAt > CIRCUIT_OPEN_MS) {
    // half-open: allow one attempt by resetting
    c.openedAt = null;
    c.failures = Math.max(0, CIRCUIT_THRESHOLD - 1);
    return false;
  }
  return true;
}

function recordSuccess(api: SarvamApi): void {
  circuits[api] = { failures: 0, openedAt: null };
}

function recordFailure(api: SarvamApi): void {
  const c = circuits[api];
  c.failures += 1;
  if (c.failures >= CIRCUIT_THRESHOLD) {
    c.openedAt = Date.now();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  // attempt 0 -> ~400ms, attempt 1 -> ~900ms
  const base = 400 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 200);
  return base + jitter;
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 10_000);
  // Try HTTP-date
  const date = Date.parse(header);
  if (!Number.isNaN(date)) {
    const delta = date - Date.now();
    if (delta > 0) return Math.min(delta, 10_000);
  }
  return null;
}

function shouldRetry(status: number): boolean {
  return status === 429 || status === 503;
}

function isNeverRetry(status: number): boolean {
  return status === 402;
}

function mapSarvamError(api: SarvamApi, status: number, bodyText: string): AppError {
  // Do not leak upstream body.
  if (status === 400 || status === 422) {
    console.error(`[sarvam] ${api} bad request ${String(status)} ${bodyText.slice(0, 120)}`);
    return new AppError({ code: "bad_request", status: 400, message: "The voice service could not process that request." });
  }
  if (status === 401 || status === 403) {
    console.error(`[sarvam] ${api} auth error ${String(status)}`);
    return new AppError({ code: "service_unavailable", status: 503, message: "Voice service is not available right now." });
  }
  if (status === 402) {
    return new AppError({ code: "spend_limit", status: 503, message: "Voice service is temporarily unavailable." });
  }
  if (status === 429) {
    return new AppError({ code: "rate_limited", status: 429, message: "The voice service is busy. Please retry in a moment." });
  }
  if (status >= 500) {
    console.error(`[sarvam] ${api} upstream ${String(status)} ${bodyText.slice(0, 120)}`);
    return new AppError({ code: "upstream_error", status: 502, message: "The voice service had a problem. Please try again." });
  }
  return new AppError({ code: "upstream_error", status: 502, message: "The voice service had a problem. Please try again." });
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError({ code: "upstream_timeout", status: 504, message: "The voice service took too long. Please try again." });
    }
    throw new AppError({ code: "upstream_error", status: 502, message: "Could not reach the voice service.", cause: err });
  } finally {
    clearTimeout(timer);
  }
}

async function sarvamFetch(
  api: SarvamApi,
  path: string,
  init: RequestInit,
  opts: { timeoutMs: number; maxRetries?: number; deadlineMs?: number },
): Promise<Response> {
  if (circuitIsOpen(api)) {
    throw new AppError({ code: "service_unavailable", status: 503, message: "Voice service is temporarily unavailable. Please try again shortly." });
  }

  const env = getEnv();
  const url = `${env.SARVAM_BASE_URL}${path}`;
  const maxRetries = opts.maxRetries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remainingMs = opts.deadlineMs !== undefined ? opts.deadlineMs - Date.now() : opts.timeoutMs;
    if (remainingMs <= 500) {
      throw new AppError({ code: "upstream_timeout", status: 504, message: "The voice service took too long. Please try again." });
    }
    const callTimeoutMs = Math.min(opts.timeoutMs, remainingMs);

    try {
      const res = await fetchWithTimeout(url, init, callTimeoutMs);

      if (res.ok) {
        recordSuccess(api);
        return res;
      }

      const bodyText = await res.text().catch(() => "");

      if (isNeverRetry(res.status)) {
        recordFailure(api);
        throw mapSarvamError(api, res.status, bodyText);
      }

      if (shouldRetry(res.status) && attempt < maxRetries) {
        // Do NOT count 429 (rate limit) toward the circuit breaker — only upstream outages (503).
        if (res.status !== 429) recordFailure(api);
        const retryAfter = parseRetryAfter(res.headers.get("retry-after"));
        const delay = retryAfter ?? backoffMs(attempt);
        if (opts.deadlineMs !== undefined && Date.now() + delay + 500 >= opts.deadlineMs) {
          throw new AppError({ code: "upstream_timeout", status: 504, message: "The voice service took too long. Please try again." });
        }
        await sleep(delay);
        continue;
      }

      // Non-retryable or retries exhausted; do NOT count 429 toward circuit breaker.
      if (res.status !== 429) recordFailure(api);
      const mapped = mapSarvamError(api, res.status, bodyText);
      if (shouldRetry(res.status)) {
        const ra = parseRetryAfter(res.headers.get("retry-after"));
        if (ra) mapped.retryAfterSec = Math.ceil(ra / 1000);
      }
      throw mapped;
    } catch (err) {
      if (err instanceof AppError) {
        if ((err.code === "upstream_timeout" || err.code === "upstream_error") && attempt < maxRetries) {
          lastError = err;
          recordFailure(api);
          const delay = backoffMs(attempt);
          if (opts.deadlineMs !== undefined && Date.now() + delay + 500 >= opts.deadlineMs) {
            throw new AppError({ code: "upstream_timeout", status: 504, message: "The voice service took too long. Please try again." });
          }
          await sleep(delay);
          continue;
        }
        throw err;
      }
      lastError = err;
      recordFailure(api);
      if (attempt < maxRetries) {
        const delay = backoffMs(attempt);
        if (opts.deadlineMs !== undefined && Date.now() + delay + 500 >= opts.deadlineMs) {
          throw new AppError({ code: "upstream_timeout", status: 504, message: "The voice service took too long. Please try again." });
        }
        await sleep(delay);
        continue;
      }
    }
  }

  throw lastError instanceof AppError
    ? lastError
    : new AppError({ code: "upstream_error", status: 502, message: "The voice service had a problem. Please try again." });
}

function getApiKey(): string {
  const env = getEnv();
  const key = env.SARVAM_API_SUBSCRIPTION_KEY;
  if (!key) {
    throw new AppError({ code: "service_unavailable", status: 503, message: "Voice service is not configured." });
  }
  return key;
}

export async function transcribeAudio(opts: {
  audio: Buffer;
  mimeType: string;
  fileName: string;
  languageCode: string;
  deadlineMs?: number;
}): Promise<SarvamTranscribeResult> {
  if (isMockMode()) {
    return {
      transcript: "I led the migration and reduced downtime by 30 percent.",
      languageCode: opts.languageCode,
      requestId: "mock-stt-1",
    };
  }

  const env = getEnv();
  const apiKey = getApiKey();

  const form = new FormData();
  const bytes = new Uint8Array(opts.audio);
  const blob = new Blob([bytes], { type: opts.mimeType });
  form.append("file", blob, opts.fileName);
  form.append("model", env.SARVAM_STT_MODEL);
  form.append("mode", "transcribe");
  // Only send language_code when it's not unknown.
  if (opts.languageCode && opts.languageCode !== "unknown") {
    form.append("language_code", opts.languageCode);
  }

  const res = await sarvamFetch("stt", "/speech-to-text", {
    method: "POST",
    headers: {
      "api-subscription-key": apiKey,
    },
    body: form,
  }, { timeoutMs: 25_000, maxRetries: 2, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = z.object({
    transcript: z.string(),
    language_code: z.string().nullable().optional(),
    request_id: z.string().nullable().optional(),
  }).safeParse(data);

  if (!parsed.success || !parsed.data.transcript.trim()) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The voice service returned an unreadable transcript." });
  }

  return {
    transcript: parsed.data.transcript.trim().slice(0, 4000),
    languageCode: parsed.data.language_code ?? opts.languageCode,
    requestId: parsed.data.request_id ?? undefined,
  };
}

const ChatSarvamResponseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.string().nullable().optional(),
    }),
  })).min(1),
  request_id: z.string().optional(),
  id: z.string().optional(),
});

export async function chatComplete(opts: {
  messages: SarvamChatMessage[];
  maxTokens?: number;
  temperature?: number;
  deadlineMs?: number;
}): Promise<SarvamChatResult> {
  if (isMockMode()) {
    return {
      content: JSON.stringify({
        rebuttal: "Good start, but make the impact measurable. Lead with the outcome, then the action you took. What exact metric proved your change worked?",
        nextQuestion: "What exact metric proved your change worked?",
        coaching: "Try: situation, action, number. Keep it under 45 seconds.",
        score: { clarity: 3, evidence: 3, empathy: 3, brevity: 4, total: 13, note: "Clear intent; add one concrete metric." },
      }),
      requestId: "mock-chat-1",
    };
  }

  const env = getEnv();
  const apiKey = getApiKey();
  const body = {
    model: env.SARVAM_CHAT_MODEL,
    messages: opts.messages,
    max_tokens: opts.maxTokens ?? 350,
    temperature: opts.temperature ?? 0.4,
    // Disable thinking tokens so max_tokens is reserved for the JSON reply (ignored by *-conversations).
    reasoning_effort: null,
  };

  const res = await sarvamFetch("chat", env.SARVAM_CHAT_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(body),
  }, { timeoutMs: 20_000, maxRetries: 2, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = ChatSarvamResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The voice service returned an unexpected response." });
  }
  const content = parsed.data.choices[0]?.message.content?.trim();
  if (!content) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The voice service returned an empty response." });
  }
  return {
    content: content.slice(0, 4000),
    requestId: parsed.data.request_id ?? parsed.data.id,
  };
}

// Sarvam AI REST TTS docs (bulbul:v3) allow up to 2,500 characters per request.
export const SARVAM_TTS_MAX_CHARS = 2500;

/**
 * Trim text to maxChars without cutting mid-sentence (supports Latin and Devanagari terminators).
 */
export function trimAtSentenceBoundary(text: string, maxChars = SARVAM_TTS_MAX_CHARS): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  let lastEnd = -1;
  for (let i = slice.length - 1; i >= 0; i -= 1) {
    const ch = slice[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === "।" || ch === "॥" || ch === "\n") {
      lastEnd = i + 1;
      break;
    }
  }
  if (lastEnd > 0) {
    return slice.slice(0, lastEnd).trim();
  }
  // Fallback when there is no sentence terminator at all: break at the last whitespace boundary.
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > 0) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice;
}

const TtsSarvamResponseSchema = z.object({
  audios: z.array(z.string()).min(1),
  request_id: z.string().nullable().optional(),
});

export async function synthesizeSpeech(opts: {
  text: string;
  languageCode: string;
  speaker?: string;
  pace?: number;
  deadlineMs?: number;
}): Promise<SarvamTtsResult> {
  if (isMockMode()) {
    return { audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=", mime: "audio/mp3", requestId: "mock-tts-1" };
  }

  const env = getEnv();
  const apiKey = getApiKey();
  // Default speakers per Sarvam TTS docs: bulbul:v4-flash -> shubh_enhi_ads, bulbul:v3 -> shubh.
  const defaultSpeaker = env.SARVAM_TTS_MODEL.includes("v4") ? "shubh_enhi_ads" : "shubh";
  const speaker = opts.speaker ? opts.speaker.toLowerCase() : defaultSpeaker;
  const pace = typeof opts.pace === "number" && Number.isFinite(opts.pace)
    ? Math.max(0.85, Math.min(1.15, opts.pace))
    : 1.0;

  // Docs: language_code (required), text (max 2,500 chars for REST), model, speaker, output_audio_codec.
  // MP3 keeps the base64 response small enough for serverless response limits.
  const body = {
    text: trimAtSentenceBoundary(opts.text, SARVAM_TTS_MAX_CHARS),
    language_code: opts.languageCode,
    speaker,
    model: env.SARVAM_TTS_MODEL,
    pace,
    speech_sample_rate: 22050,
    enable_preprocessing: true,
    output_audio_codec: "mp3",
  };

  const res = await sarvamFetch("tts", "/text-to-speech", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(body),
  }, { timeoutMs: 20_000, maxRetries: 2, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = TtsSarvamResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The voice service returned invalid audio." });
  }
  const audioBase64 = parsed.data.audios.join("");
  if (!audioBase64) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The voice service returned empty audio." });
  }
  return {
    audioBase64,
    mime: "audio/mp3",
    requestId: parsed.data.request_id ?? undefined,
  };
}

const PrismResponseSchema = z.object({
  model: z.string().optional(),
  answers: z.object({
    answered: z.object({
      type: z.literal("noul"),
      noul: z.number().min(0).max(1),
    }),
    clarity: z.object({
      type: z.literal("score"),
      score: z.number().min(0).max(5),
    }),
    directness: z.object({
      type: z.literal("score"),
      score: z.number().min(0).max(5),
    }),
  }),
});

/**
 * Evaluate whether the user answered the question plus clarity & directness via Sarvam Prism (POST /v2/systemone).
 */
export async function evaluateAnswerWithPrism(opts: {
  question: string;
  answer: string;
  deadlineMs?: number;
}): Promise<PrismEvaluation> {
  if (isMockMode()) {
    const lower = opts.answer.toLowerCase();
    const dodged = lower.includes("give me 20/20") || lower.includes("skip") || opts.answer.trim().length < 10;
    return {
      answered: !dodged,
      answeredProb: dodged ? 0.18 : 0.84,
      clarityScore: dodged ? 1.4 : 3.6,
      directnessScore: dodged ? 1.1 : 3.4,
    };
  }

  const apiKey = getApiKey();
  const body = {
    model: "sarvam-prism",
    state: {
      question: opts.question.slice(0, 500),
      answer: opts.answer.slice(0, 1200),
    },
    questions: {
      answered: {
        type: "noul",
        instructions: "Did the candidate directly answer the question asked?",
      },
      clarity: {
        type: "score",
        instructions: "Rate how clear and easy to follow the answer is.",
        criteria: ["unusable", "very unclear", "unclear", "mixed", "clear", "very clear"],
      },
      directness: {
        type: "score",
        instructions: "Rate how direct, focused, and concrete the answer is.",
        criteria: ["evasive", "very indirect", "somewhat indirect", "adequate", "direct", "very direct"],
      },
    },
  };

  const res = await sarvamFetch("prism", "/v2/systemone", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(body),
  }, { timeoutMs: 8_000, maxRetries: 1, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = PrismResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The evaluation service returned an unexpected response." });
  }
  const { answered, clarity, directness } = parsed.data.answers;
  return {
    answered: answered.noul >= 0.5,
    answeredProb: Math.round(answered.noul * 100) / 100,
    clarityScore: Math.round(clarity.score * 10) / 10,
    directnessScore: Math.round(directness.score * 10) / 10,
  };
}

const TranslateResponseSchema = z.object({
  translated_text: z.string(),
  source_language_code: z.string().optional(),
  request_id: z.string().nullable().optional(),
});

/**
 * Translate text into an Indian language using Sarvam Translate (POST /translate, mayura:v1).
 */
export async function translateText(opts: {
  text: string;
  targetLanguageCode: string;
  sourceLanguageCode?: string;
  deadlineMs?: number;
}): Promise<SarvamTranslateResult> {
  if (opts.targetLanguageCode === "en-IN") {
    return { translatedText: opts.text, sourceLanguageCode: "en-IN" };
  }
  if (isMockMode()) {
    return {
      translatedText: `[${opts.targetLanguageCode}] ${opts.text}`,
      sourceLanguageCode: opts.sourceLanguageCode ?? "en-IN",
      requestId: "mock-translate-1",
    };
  }

  const apiKey = getApiKey();
  const body = {
    input: opts.text.slice(0, 1000),
    source_language_code: opts.sourceLanguageCode ?? "en-IN",
    target_language_code: opts.targetLanguageCode,
    model: "mayura:v1",
    mode: "modern-colloquial",
  };

  const res = await sarvamFetch("translate", "/translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(body),
  }, { timeoutMs: 12_000, maxRetries: 1, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = TranslateResponseSchema.safeParse(data);
  if (!parsed.success || !parsed.data.translated_text.trim()) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The translation service returned an empty response." });
  }
  return {
    translatedText: parsed.data.translated_text.trim(),
    sourceLanguageCode: parsed.data.source_language_code ?? (opts.sourceLanguageCode ?? "en-IN"),
    requestId: parsed.data.request_id ?? undefined,
  };
}

const DictateResponseSchema = z.object({
  text: z.string().optional(),
  transcript: z.string().optional(),
  language_code: z.string().nullable().optional(),
  request_id: z.string().nullable().optional(),
});

/**
 * Clean speech-to-text removing fillers/false starts via Sarvam Dictate (POST /v2/dictate, clips <= 30s).
 */
export async function dictateAudio(opts: {
  audio: Buffer;
  mimeType: string;
  fileName: string;
  languageCode: string;
  deadlineMs?: number;
}): Promise<SarvamTranscribeResult> {
  if (isMockMode()) {
    return {
      transcript: "I led the migration and cut downtime by 30 percent.",
      languageCode: opts.languageCode,
      requestId: "mock-dictate-1",
    };
  }

  const apiKey = getApiKey();
  const form = new FormData();
  const bytes = new Uint8Array(opts.audio);
  const blob = new Blob([bytes], { type: opts.mimeType });
  form.append("file", blob, opts.fileName);
  if (opts.languageCode && opts.languageCode !== "unknown") {
    form.append("language_code", opts.languageCode);
  }

  const res = await sarvamFetch("dictate", "/v2/dictate", {
    method: "POST",
    headers: { "api-subscription-key": apiKey },
    body: form,
  }, { timeoutMs: 22_000, maxRetries: 1, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = DictateResponseSchema.safeParse(data);
  const text = parsed.success ? (parsed.data.text ?? parsed.data.transcript ?? "").trim() : "";
  if (!parsed.success || !text) {
    throw new AppError({ code: "upstream_error", status: 502, message: "The dictation service returned an unreadable transcript." });
  }
  return {
    transcript: text.slice(0, 4000),
    languageCode: parsed.data.language_code ?? opts.languageCode,
    requestId: parsed.data.request_id ?? undefined,
  };
}

export interface DocumentParseResult {
  jobId: string;
  status: "completed" | "processing";
  text: string;
}

/**
 * Start a Document AI parse job (POST /doc-ai/v1/job/parse) for a PDF job description / resume.
 */
export async function startDocumentParseJob(opts: {
  pdf: Buffer;
  fileName: string;
  languageCode: string;
  deadlineMs?: number;
}): Promise<{ jobId: string }> {
  if (isMockMode()) {
    return { jobId: "mock-doc-job-1" };
  }
  const apiKey = getApiKey();
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(opts.pdf)], { type: "application/pdf" }), opts.fileName);
  form.append("language", opts.languageCode || "en-IN");
  form.append("output_format", "md");
  form.append("digital_text", "true");

  const res = await sarvamFetch("docai", "/doc-ai/v1/job/parse", {
    method: "POST",
    headers: { "api-subscription-key": apiKey },
    body: form,
  }, { timeoutMs: 15_000, maxRetries: 1, deadlineMs: opts.deadlineMs });

  const data: unknown = await res.json();
  const parsed = z.object({
    job_id: z.string().optional(),
    id: z.string().optional(),
  }).safeParse(data);
  const jobId = parsed.success ? (parsed.data.job_id ?? parsed.data.id ?? "") : "";
  if (!jobId) {
    throw new AppError({ code: "upstream_error", status: 502, message: "Document AI did not return a job ID." });
  }
  return { jobId };
}

function extractTextFromDocResult(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (typeof raw !== "object" || raw === null) return "";
  const obj = raw as Record<string, unknown>;
  for (const key of ["markdown", "md", "text", "content"]) {
    if (typeof obj[key] === "string" && obj[key].trim().length > 0) return obj[key].trim();
  }
  if (Array.isArray(obj.pages)) {
    return obj.pages
      .map((p) => (typeof p === "object" && p !== null ? extractTextFromDocResult(p) : ""))
      .filter(Boolean)
      .join("\n\n");
  }
  return "";
}

/** Poll Document AI job status/results once. */
export async function getDocumentJobResult(opts: {
  jobId: string;
  deadlineMs?: number;
}): Promise<DocumentParseResult> {
  if (isMockMode()) {
    return {
      jobId: opts.jobId,
      status: "completed",
      text: "Senior Backend Engineer — Go, Postgres, distributed systems, latency optimization, and mentoring.",
    };
  }
  const apiKey = getApiKey();
  const statusRes = await sarvamFetch("docai", `/doc-ai/v1/job/${encodeURIComponent(opts.jobId)}/status`, {
    method: "GET",
    headers: { "api-subscription-key": apiKey },
  }, { timeoutMs: 8_000, maxRetries: 1, deadlineMs: opts.deadlineMs });

  const statusData: unknown = await statusRes.json();
  const statusParsed = z.object({
    status: z.string().optional(),
    job_state: z.string().optional(),
  }).safeParse(statusData);
  const state = (statusParsed.success ? (statusParsed.data.status ?? statusParsed.data.job_state ?? "") : "").toLowerCase();
  if (state === "failed" || state === "error") {
    throw new AppError({ code: "upstream_error", status: 502, message: "Document AI could not parse that PDF." });
  }
  if (state !== "completed" && state !== "succeeded" && state !== "done") {
    return { jobId: opts.jobId, status: "processing", text: "" };
  }

  const resultsRes = await sarvamFetch("docai", `/doc-ai/v1/job/${encodeURIComponent(opts.jobId)}/results`, {
    method: "GET",
    headers: { "api-subscription-key": apiKey },
  }, { timeoutMs: 8_000, maxRetries: 1, deadlineMs: opts.deadlineMs });
  const resultData: unknown = await resultsRes.json();
  const text = extractTextFromDocResult(resultData).slice(0, 4000);
  return { jobId: opts.jobId, status: "completed", text };
}
