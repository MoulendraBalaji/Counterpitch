import { z } from "zod";
import { getEnv, isMockMode } from "./env.js";
import { SessionStateSchema, type Score, type ScenarioKind, type SessionState } from "../../src/schemas/api.js";

const STORE_TIMEOUT_MS = 10_000;

export class StoreUnavailableError extends Error {
  public readonly causeValue: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "StoreUnavailableError";
    this.causeValue = cause;
  }
}

export interface RateLimitRpcResult {
  allowed: boolean;
  remaining: number;
  resetSec: number;
}

export type BeginTurnResult =
  | { state: "acquired" }
  | { state: "in_progress" }
  | { state: "completed"; response: unknown };

export interface AppendTurnAtomicParams {
  sessionId: string;
  idempotencyKey: string;
  userContent: string;
  assistantContent: string;
  score: Score;
  scenario: ScenarioKind;
  currentQuestion?: string | null;
  response: unknown;
  ttlSec: number;
}

export interface DataStore {
  getSessionRecord(id: string): Promise<SessionState | null>;
  upsertSessionRecord(record: SessionState, ttlSec: number): Promise<void>;
  deleteSessionRecord(id: string): Promise<void>;
  checkRateLimit(key: string, max: number, windowSec: number): Promise<RateLimitRpcResult>;
  beginTurn(sessionId: string, idempotencyKey: string, ttlSec: number): Promise<BeginTurnResult>;
  appendTurnAtomic(params: AppendTurnAtomicParams): Promise<SessionState>;
  releaseTurn(sessionId: string, idempotencyKey: string): Promise<void>;
  getSessionTtlForTests?(id: string): number;
}

const SessionRowSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  expires_at: z.string(),
  turns: z.unknown(),
  scores: z.unknown(),
  scenario: z.string().nullable().optional(),
  current_question: z.string().nullable().optional(),
});

const RateLimitRowSchema = z.object({
  allowed: z.boolean(),
  remaining: z.number().int().min(0),
  reset_sec: z.number().int().min(0),
});

const BeginTurnRowSchema = z.object({
  state: z.enum(["acquired", "in_progress", "completed"]),
  response: z.unknown().nullable().optional(),
});

function buildSupabaseHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  // Works with both legacy JWT service_role keys and modern sb_secret_* keys.
  const headers: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
    ...extra,
  };
  if (serviceKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

async function supabaseFetch(path: string, init: RequestInit): Promise<Response> {
  const env = getEnv();
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) {
    throw new StoreUnavailableError("Supabase is not configured.");
  }

  try {
    return await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: buildSupabaseHeaders(serviceKey, init.headers as Record<string, string> | undefined),
      signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new StoreUnavailableError("Supabase is unavailable.", cause);
  }
}

function rowToSession(row: z.infer<typeof SessionRowSchema>): SessionState | null {
  if (Date.parse(row.expires_at) <= Date.now()) return null;
  const createdMs = Date.parse(row.created_at);
  const parsed = SessionStateSchema.safeParse({
    id: row.id,
    createdAt: Number.isFinite(createdMs) ? createdMs : Date.now(),
    turns: row.turns,
    scores: row.scores,
    scenario: row.scenario ?? undefined,
    currentQuestion: row.current_question ?? null,
  });
  return parsed.success ? parsed.data : null;
}

class SupabaseStore implements DataStore {
  async getSessionRecord(id: string): Promise<SessionState | null> {
    const query = `id=eq.${encodeURIComponent(id)}&select=id,created_at,expires_at,turns,scores,scenario,current_question&limit=1`;
    const res = await supabaseFetch(`/rest/v1/cp_sessions?${query}`, { method: "GET" });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase GET failed (${String(res.status)}).`);
    }
    const raw: unknown = await res.json();
    const parsed = z.array(SessionRowSchema).safeParse(raw);
    if (!parsed.success) {
      throw new StoreUnavailableError("Supabase returned invalid session rows.");
    }
    const row = parsed.data[0];
    return row ? rowToSession(row) : null;
  }

  async upsertSessionRecord(record: SessionState, ttlSec: number): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();
    const createdAt = new Date(record.createdAt).toISOString();
    const payload = {
      id: record.id,
      created_at: createdAt,
      expires_at: expiresAt,
      turns: record.turns,
      scores: record.scores,
      scenario: record.scenario ?? null,
      current_question: record.currentQuestion ?? null,
    };
    const res = await supabaseFetch("/rest/v1/cp_sessions?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase UPSERT failed (${String(res.status)}).`);
    }
  }

  async deleteSessionRecord(id: string): Promise<void> {
    const query = `id=eq.${encodeURIComponent(id)}`;
    const res = await supabaseFetch(`/rest/v1/cp_sessions?${query}`, { method: "DELETE" });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase DELETE failed (${String(res.status)}).`);
    }
  }

  async checkRateLimit(key: string, max: number, windowSec: number): Promise<RateLimitRpcResult> {
    const res = await supabaseFetch("/rest/v1/rpc/cp_check_rate_limit", {
      method: "POST",
      body: JSON.stringify({
        p_key: key,
        p_limit: max,
        p_window_sec: windowSec,
      }),
    });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase RPC failed (${String(res.status)}).`);
    }
    const raw: unknown = await res.json();
    const rows = z.array(RateLimitRowSchema).safeParse(raw);
    if (!rows.success || !rows.data[0]) {
      throw new StoreUnavailableError("Supabase returned invalid rate-limit result.");
    }
    const first = rows.data[0];
    return {
      allowed: first.allowed,
      remaining: first.remaining,
      resetSec: first.reset_sec,
    };
  }

  async beginTurn(sessionId: string, idempotencyKey: string, ttlSec: number): Promise<BeginTurnResult> {
    const res = await supabaseFetch("/rest/v1/rpc/cp_begin_turn", {
      method: "POST",
      body: JSON.stringify({
        p_session_id: sessionId,
        p_idempotency_key: idempotencyKey,
        p_ttl_sec: ttlSec,
      }),
    });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase beginTurn RPC failed (${String(res.status)}).`);
    }
    const raw: unknown = await res.json();
    const rows = z.array(BeginTurnRowSchema).safeParse(raw);
    const first = rows.success ? rows.data[0] : undefined;
    if (!first) {
      throw new StoreUnavailableError("Supabase returned invalid beginTurn result.");
    }
    if (first.state === "completed") {
      return { state: "completed", response: first.response };
    }
    return { state: first.state };
  }

  async appendTurnAtomic(params: AppendTurnAtomicParams): Promise<SessionState> {
    const res = await supabaseFetch("/rest/v1/rpc/cp_append_turn_atomic", {
      method: "POST",
      body: JSON.stringify({
        p_session_id: params.sessionId,
        p_idempotency_key: params.idempotencyKey,
        p_user_content: params.userContent.slice(0, 1200),
        p_assistant_content: params.assistantContent.slice(0, 1200),
        p_score: params.score,
        p_scenario: params.scenario,
        p_response: params.response,
        p_ttl_sec: params.ttlSec,
        p_current_question: params.currentQuestion ? params.currentQuestion.slice(0, 500) : null,
      }),
    });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase appendTurnAtomic RPC failed (${String(res.status)}).`);
    }
    const raw: unknown = await res.json();
    const rows = z.array(SessionRowSchema).safeParse(raw);
    const row = rows.success ? rows.data[0] : undefined;
    const session = row ? rowToSession(row) : null;
    if (!session) {
      throw new StoreUnavailableError("Supabase returned invalid session after atomic append.");
    }
    return session;
  }

  async releaseTurn(sessionId: string, idempotencyKey: string): Promise<void> {
    const res = await supabaseFetch("/rest/v1/rpc/cp_release_turn", {
      method: "POST",
      body: JSON.stringify({
        p_session_id: sessionId,
        p_idempotency_key: idempotencyKey,
      }),
    });
    if (!res.ok) {
      throw new StoreUnavailableError(`Supabase releaseTurn RPC failed (${String(res.status)}).`);
    }
  }
}

/**
 * In-memory store used ONLY when SARVAM_MOCK=1 and no Supabase credentials are set (local/tests).
 * Implements per-session mutex + idempotency semantics matching Postgres cp_append_turn_atomic.
 */
class MemoryStore implements DataStore {
  private sessions = new Map<string, { value: SessionState; expiresAt: number }>();
  private limits = new Map<string, { count: number; expiresAt: number }>();
  private idempotency = new Map<string, { state: "in_progress" | "completed"; response?: unknown; expiresAt: number }>();
  private locks = new Map<string, Promise<void>>();

  private async withSessionLock<T>(sessionId: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.locks.get(sessionId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => { release = resolve; });
    this.locks.set(sessionId, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(sessionId) === next) {
        this.locks.delete(sessionId);
      }
    }
  }

  getSessionRecord(id: string): Promise<SessionState | null> {
    const entry = this.sessions.get(id);
    if (!entry) return Promise.resolve(null);
    if (entry.expiresAt <= Date.now()) {
      this.sessions.delete(id);
      return Promise.resolve(null);
    }
    return Promise.resolve(entry.value);
  }

  upsertSessionRecord(record: SessionState, ttlSec: number): Promise<void> {
    this.sessions.set(record.id, { value: record, expiresAt: Date.now() + ttlSec * 1000 });
    return Promise.resolve();
  }

  deleteSessionRecord(id: string): Promise<void> {
    this.sessions.delete(id);
    const prefix = `${id}:`;
    for (const k of this.idempotency.keys()) {
      if (k.startsWith(prefix)) this.idempotency.delete(k);
    }
    return Promise.resolve();
  }

  checkRateLimit(key: string, max: number, windowSec: number): Promise<RateLimitRpcResult> {
    const now = Date.now();
    const entry = this.limits.get(key);
    const active = entry && entry.expiresAt > now;
    const count = (active ? entry.count : 0) + 1;
    const expiresAt = active ? entry.expiresAt : now + windowSec * 1000;
    this.limits.set(key, { count, expiresAt });
    return Promise.resolve({
      allowed: count <= max,
      remaining: Math.max(0, max - count),
      resetSec: Math.max(0, Math.ceil((expiresAt - now) / 1000)),
    });
  }

  beginTurn(sessionId: string, idempotencyKey: string, ttlSec: number): Promise<BeginTurnResult> {
    return this.withSessionLock(sessionId, () => {
      const k = `${sessionId}:${idempotencyKey}`;
      const existing = this.idempotency.get(k);
      if (existing && existing.expiresAt > Date.now()) {
        if (existing.state === "completed") {
          return { state: "completed", response: existing.response };
        }
        return { state: "in_progress" };
      }
      this.idempotency.set(k, { state: "in_progress", expiresAt: Date.now() + ttlSec * 1000 });
      return { state: "acquired" };
    });
  }

  appendTurnAtomic(params: AppendTurnAtomicParams): Promise<SessionState> {
    return this.withSessionLock(params.sessionId, () => {
      const entry = this.sessions.get(params.sessionId);
      if (!entry || entry.expiresAt <= Date.now()) {
        throw new StoreUnavailableError("Session missing or expired.");
      }
      const next: SessionState = {
        ...entry.value,
        turns: [
          ...entry.value.turns,
          { role: "user" as const, content: params.userContent.slice(0, 1200) },
          { role: "assistant" as const, content: params.assistantContent.slice(0, 1200) },
        ].slice(-20),
        scores: [...entry.value.scores, params.score].slice(-20),
        scenario: params.scenario,
        currentQuestion: params.currentQuestion ? params.currentQuestion.slice(0, 500) : entry.value.currentQuestion,
      };
      this.sessions.set(params.sessionId, { value: next, expiresAt: Date.now() + params.ttlSec * 1000 });
      this.idempotency.set(`${params.sessionId}:${params.idempotencyKey}`, {
        state: "completed",
        response: params.response,
        expiresAt: Date.now() + params.ttlSec * 1000,
      });
      return next;
    });
  }

  releaseTurn(sessionId: string, idempotencyKey: string): Promise<void> {
    return this.withSessionLock(sessionId, () => {
      const k = `${sessionId}:${idempotencyKey}`;
      const existing = this.idempotency.get(k);
      if (existing && existing.state === "in_progress") {
        this.idempotency.delete(k);
      }
    });
  }

  getSessionTtlForTests(id: string): number {
    const entry = this.sessions.get(id);
    if (!entry) return -2;
    const remaining = Math.ceil((entry.expiresAt - Date.now()) / 1000);
    return remaining > 0 ? remaining : -2;
  }
}

let supabaseInstance: SupabaseStore | null = null;
let memoryInstance: MemoryStore | null = null;

function hasSupabaseConfig(): boolean {
  const env = getEnv();
  return Boolean(env.SUPABASE_URL.trim() && env.SUPABASE_SERVICE_ROLE_KEY.trim());
}

export function getMemoryStore(): MemoryStore {
  if (!memoryInstance) memoryInstance = new MemoryStore();
  return memoryInstance;
}

export function resetMemoryStore(): void {
  memoryInstance = null;
}

export function getStoreOrMemory(): DataStore | null {
  if (hasSupabaseConfig()) {
    if (!supabaseInstance) supabaseInstance = new SupabaseStore();
    return supabaseInstance;
  }
  if (isMockMode()) return getMemoryStore();
  return null;
}

/**
 * Paid-call paths MUST use this (fail closed when Supabase is missing or unreachable in live mode).
 */
export function requireStoreForPaidCalls(): Promise<DataStore> {
  if (isMockMode()) {
    const s = getStoreOrMemory();
    if (!s) return Promise.reject(new StoreUnavailableError("Store unavailable."));
    return Promise.resolve(s);
  }
  if (!hasSupabaseConfig()) {
    return Promise.reject(new StoreUnavailableError("Supabase is not configured."));
  }
  if (!supabaseInstance) supabaseInstance = new SupabaseStore();
  // Actual RPC/upsert immediately after runs before any paid Sarvam call and fails closed if Supabase is down.
  return Promise.resolve(supabaseInstance);
}
