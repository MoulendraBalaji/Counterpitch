import { randomBytes, randomUUID } from "node:crypto";
import type { VercelRequest, VercelResponse } from "./vercel-types.js";
import { getEnv } from "./env.js";
import { hmacSha256Hex, timingSafeEqualHex } from "./crypto.js";
import {
  getStoreOrMemory,
  requireStoreForPaidCalls,
  StoreUnavailableError,
  type BeginTurnResult,
} from "./supabase.js";
import { AppError } from "./errors.js";
import { readHeader } from "./request.js";
import { SessionStateSchema, type SessionState, type Score, type ScenarioKind } from "../../src/schemas/api.js";

const COOKIE_NAME = "cp_session";
export const SESSION_TTL_SEC = 60 * 60; // 1 hour

export type SessionRecord = SessionState;

function signSessionId(id: string, secret: string): string {
  return hmacSha256Hex(secret, id);
}

function makeSessionId(): string {
  return `${randomUUID()}.${randomBytes(16).toString("hex")}`;
}

export function serializeCookie(name: string, value: string, opts: { maxAgeSec: number; secure: boolean }): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${String(opts.maxAgeSec)}`,
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function parseCookies(header: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(header) ? header.join("; ") : (header ?? "");
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        // Ignore malformed cookie encoding.
      }
    }
  }
  return out;
}

function shouldUseSecureCookie(req?: VercelRequest): boolean {
  if (process.env.NODE_ENV === "production") return true;
  if (process.env.VERCEL === "1") return true;
  const p = req ? readHeader(req, "x-forwarded-proto") : undefined;
  if (p === "https") return true;
  return false;
}

function emptySession(id: string): SessionRecord {
  return {
    id,
    createdAt: Date.now(),
    turns: [],
    scores: [],
  };
}

export function makeSessionCookieValue(id: string): string {
  const env = getEnv();
  const sig = signSessionId(id, env.SESSION_SECRET);
  return `${id}.${sig}`;
}

export function verifySessionCookieValue(value: string): string | null {
  const env = getEnv();
  const lastDot = value.lastIndexOf(".");
  if (lastDot <= 0) return null;
  const id = value.slice(0, lastDot);
  const sig = value.slice(lastDot + 1);
  if (!id || !sig) return null;
  if (!/^[a-f0-9-]{36}\.[a-f0-9]{32}$/i.test(id)) return null;
  const expected = signSessionId(id, env.SESSION_SECRET);
  if (!timingSafeEqualHex(sig, expected)) return null;
  return id;
}

export function setSessionCookie(res: VercelResponse, sessionId: string, req?: VercelRequest): void {
  const value = makeSessionCookieValue(sessionId);
  const cookie = serializeCookie(COOKIE_NAME, value, {
    maxAgeSec: SESSION_TTL_SEC,
    secure: shouldUseSecureCookie(req),
  });
  res.setHeader("Set-Cookie", cookie);
}

export function touchSessionCookie(res: VercelResponse, sessionId: string, req?: VercelRequest): void {
  setSessionCookie(res, sessionId, req);
}

export async function getSession(req: VercelRequest): Promise<SessionRecord | null> {
  const cookies = parseCookies(readHeader(req, "cookie"));
  const raw = cookies[COOKIE_NAME];
  if (!raw) return null;
  const id = verifySessionCookieValue(raw);
  if (!id) return null;

  const store = getStoreOrMemory();
  if (!store) {
    // Store unconfigured/unavailable for a validly signed cookie -> 503, never 401.
    throw new StoreUnavailableError("Session store is unavailable.");
  }

  let data: SessionState | null;
  try {
    data = await store.getSessionRecord(id);
  } catch (cause) {
    if (cause instanceof StoreUnavailableError) throw cause;
    throw new StoreUnavailableError("Session store failed.", cause);
  }

  if (!data) return null;
  const parsed = SessionStateSchema.safeParse(data);
  if (!parsed.success) return null;
  if (parsed.data.id !== id) return null;
  return parsed.data;
}

export async function createSession(res: VercelResponse, req?: VercelRequest): Promise<SessionRecord> {
  const store = await requireStoreForPaidCalls();
  const id = makeSessionId();
  const record = emptySession(id);
  await store.upsertSessionRecord(record, SESSION_TTL_SEC);
  setSessionCookie(res, id, req);
  return record;
}

export async function saveSession(record: SessionRecord): Promise<void> {
  const store = await requireStoreForPaidCalls();
  const parsed = SessionStateSchema.safeParse(record);
  if (!parsed.success) {
    throw new AppError({ code: "internal_error", status: 500, message: "Invalid session state.", expose: false });
  }
  await store.upsertSessionRecord(parsed.data, SESSION_TTL_SEC);
}

export async function appendTurns(
  sessionId: string,
  entries: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
  score?: Score,
  scenario?: ScenarioKind,
): Promise<SessionRecord> {
  const store = await requireStoreForPaidCalls();
  const data = await store.getSessionRecord(sessionId);
  if (!data) {
    throw new AppError({ code: "unauthorized", status: 401, message: "Session expired. Start again." });
  }
  const parsed = SessionStateSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError({ code: "unauthorized", status: 401, message: "Session invalid. Start again." });
  }
  const sanitized = entries.map((t) => ({ role: t.role, content: t.content.slice(0, 1200) }));
  const next: SessionRecord = {
    ...parsed.data,
    turns: [...parsed.data.turns, ...sanitized].slice(-20),
    scores: score ? [...parsed.data.scores, score].slice(-20) : parsed.data.scores,
    scenario: scenario ?? parsed.data.scenario,
  };
  await store.upsertSessionRecord(next, SESSION_TTL_SEC);
  return next;
}

export async function appendTurn(
  sessionId: string,
  turn: { role: "user" | "assistant"; content: string },
  score?: Score,
  scenario?: ScenarioKind,
): Promise<SessionRecord> {
  return appendTurns(sessionId, [turn], score, scenario);
}

export async function beginTurn(sessionId: string, idempotencyKey: string): Promise<BeginTurnResult> {
  const store = await requireStoreForPaidCalls();
  return store.beginTurn(sessionId, idempotencyKey, SESSION_TTL_SEC);
}

export async function appendTurnAtomic(params: {
  sessionId: string;
  idempotencyKey: string;
  userContent: string;
  assistantContent: string;
  score: Score;
  scenario: ScenarioKind;
  currentQuestion?: string | null;
  response: unknown;
}): Promise<SessionRecord> {
  const store = await requireStoreForPaidCalls();
  return store.appendTurnAtomic({ ...params, ttlSec: SESSION_TTL_SEC });
}

export async function releaseTurn(sessionId: string, idempotencyKey: string): Promise<void> {
  const store = getStoreOrMemory();
  if (!store) return;
  await store.releaseTurn(sessionId, idempotencyKey).catch(() => {});
}

export async function deleteSession(sessionId: string): Promise<void> {
  const store = getStoreOrMemory();
  if (!store) {
    throw new AppError({ code: "service_unavailable", status: 503, message: "Session store is unavailable." });
  }
  await store.deleteSessionRecord(sessionId);
}

export function clearSessionCookie(res: VercelResponse, req?: VercelRequest): void {
  const cookie = serializeCookie(COOKIE_NAME, "", {
    maxAgeSec: 0,
    secure: shouldUseSecureCookie(req),
  });
  res.setHeader("Set-Cookie", cookie);
}
