import { randomUUID } from "node:crypto";
import type { VercelRequest, VercelResponse } from "./vercel-types.js";
import type { z } from "zod";
import { AppError, toSafeError } from "./errors.js";
import { getClientIp, rateLimitOrThrow, spendGateOrThrow } from "./limits.js";
import { createSession, getSession, touchSessionCookie, type SessionRecord } from "./session.js";
import { readHeader, readQuery, readRawBody } from "./request.js";

export interface JsonHandlerContext {
  req: VercelRequest;
  res: VercelResponse;
  requestId: string;
  session: SessionRecord | null;
  ip: string;
}

export interface RateLimitConfig {
  /** Namespace segment (e.g. "turn", "stt", "session", "health"). */
  route?: string;
  /** Max requests per window (legacy fallback when ipMax/sessionMax omitted). */
  max?: number;
  /** Per-IP max per window (sized for shared networks / offices / campuses). */
  ipMax?: number;
  /** Strict per-session max per window. */
  sessionMax?: number;
  windowSec: number;
  scope: "ip" | "session" | "both";
}

export interface JsonHandlerOptions<TBody> {
  allowedMethods: Array<"GET" | "POST" | "OPTIONS">;
  schema?: z.ZodType<TBody>;
  /** If true (default), a valid signed session cookie is required; never auto-created. */
  requireSession?: boolean;
  /** If true, create a session when missing (only for session bootstrap endpoints). */
  createSessionIfMissing?: boolean;
  /** Max parsed JSON bytes. */
  maxBodyBytes?: number;
  /** Which sarvam bucket to charge (also enforces global spend guard). */
  sarvamBucket?: "stt" | "tts" | "chat";
  rateLimit?: RateLimitConfig;
}

const DEFAULT_MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES ?? "65536");

function getRequestId(req: VercelRequest): string {
  const raw = readHeader(req, "x-request-id");
  if (raw && /^[a-zA-Z0-9-]{8,80}$/.test(raw)) return raw;
  return randomUUID();
}

function getAllowedOrigins(): string[] {
  const raw = process.env.APP_ORIGIN ?? "";
  const origins = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // Also allow this exact project's Vercel deployment URLs (never wildcard).
  for (const host of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const clean = host?.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (clean) origins.push(`https://${clean}`);
  }
  return Array.from(new Set(origins));
}

function isOriginAllowed(req: VercelRequest): boolean {
  const allowed = getAllowedOrigins();
  const origin = readHeader(req, "origin");
  if (!origin) {
    // For state-changing endpoints we require Origin; for GET allow missing.
    return req.method === "GET" || req.method === "HEAD";
  }
  if (allowed.length === 0) {
    try {
      const u = new URL(origin);
      return u.hostname === "localhost" || u.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }
  return allowed.includes(origin);
}

function assertContentTypeJson(req: VercelRequest): void {
  const value = readHeader(req, "content-type");
  if (!value || !value.toLowerCase().includes("application/json")) {
    throw new AppError({
      code: "unsupported_media_type",
      status: 415,
      message: "Content-Type must be application/json.",
    });
  }
}

async function readJsonBody(req: VercelRequest, maxBytes: number): Promise<unknown> {
  const already = readRawBody(req);
  if (already !== null) {
    const raw = typeof already === "string" ? already : JSON.stringify(already);
    const size = Buffer.byteLength(raw, "utf8");
    if (size > maxBytes) {
      throw new AppError({ code: "payload_too_large", status: 413, message: "Request body is too large." });
    }
    if (typeof already === "string") {
      try {
        return JSON.parse(already) as unknown;
      } catch {
        throw new AppError({ code: "bad_request", status: 400, message: "Invalid JSON body." });
      }
    }
    return already;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  await new Promise<void>((resolve, reject) => {
    req.on("data", (chunk: unknown) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      total += buf.length;
      if (total > maxBytes) {
        reject(new AppError({ code: "payload_too_large", status: 413, message: "Request body is too large." }));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => { resolve(); });
    req.on("error", () => { reject(new AppError({ code: "bad_request", status: 400, message: "Could not read request body." })); });
  });
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError({ code: "bad_request", status: 400, message: "Invalid JSON body." });
  }
}

export function sendJson(res: VercelResponse, status: number, body: unknown, requestId: string): void {
  res.status(status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

export function parseAllowedOriginForCors(req: VercelRequest): string | null {
  const origin = readHeader(req, "origin");
  if (!origin) return null;
  if (isOriginAllowed(req)) return origin;
  return null;
}

export function withJsonHandler<TBody>(
  options: JsonHandlerOptions<TBody>,
  handler: (ctx: JsonHandlerContext & { session: SessionRecord }, body: TBody) => Promise<void> | void,
): (req: VercelRequest, res: VercelResponse) => Promise<void> {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    const requestId = getRequestId(req);
    try {
      const method = (req.method ?? "").toUpperCase();
      if (!options.allowedMethods.includes(method as "GET" | "POST" | "OPTIONS")) {
        res.setHeader("Allow", options.allowedMethods.join(", "));
        throw new AppError({ code: "method_not_allowed", status: 405, message: "Method not allowed." });
      }

      const corsOrigin = parseAllowedOriginForCors(req);
      if (corsOrigin) {
        res.setHeader("Access-Control-Allow-Origin", corsOrigin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Request-Id, Idempotency-Key");
        res.setHeader("Access-Control-Allow-Methods", options.allowedMethods.join(", "));
        res.setHeader("Vary", "Origin");
      }

      if (method === "OPTIONS") {
        res.status(204).setHeader("X-Request-Id", requestId).end();
        return;
      }

      if (!isOriginAllowed(req)) {
        throw new AppError({ code: "forbidden", status: 403, message: "Origin not allowed." });
      }

      const ip = getClientIp(req);

      const baseLimit = options.rateLimit ?? {
        route: "default",
        ipMax: Number(process.env.RATE_LIMIT_IP_MAX ?? "600"),
        sessionMax: Number(process.env.RATE_LIMIT_SESSION_MAX ?? "30"),
        windowSec: 3600,
        scope: "ip" as const,
      };
      const route = baseLimit.route ?? "default";
      const ipMax = baseLimit.ipMax ?? baseLimit.max ?? Number(process.env.RATE_LIMIT_IP_MAX ?? "600");
      const sessionMax = Math.min(
        baseLimit.sessionMax ?? baseLimit.max ?? 30,
        Number(process.env.RATE_LIMIT_SESSION_MAX ?? "30"),
      );

      // Namespaced per-IP guard (route + window) before reading body.
      if (baseLimit.scope === "ip" || baseLimit.scope === "both") {
        await rateLimitOrThrow({
          key: `${route}:ip:${String(baseLimit.windowSec)}:${ip}`,
          max: ipMax,
          windowSec: baseLimit.windowSec,
          requestId,
        });
      }

      let body: unknown = undefined;
      if (method === "POST") {
        assertContentTypeJson(req);
        body = await readJsonBody(req, options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES);
      } else {
        body = readQuery(req);
      }

      const needsSession = options.requireSession ?? true;
      const createIfMissing = options.createSessionIfMissing ?? false;
      let session: SessionRecord | null = await getSession(req);
      if (!session && createIfMissing) {
        session = await createSession(res, req);
      }
      if (needsSession && !session) {
        throw new AppError({ code: "unauthorized", status: 401, message: "Session required. Start again." });
      }
      if (session) {
        touchSessionCookie(res, session.id, req);
      }

      // Validate body with zod BEFORE charging per-session limit, daily cap, or Sarvam bucket.
      let parsed: TBody;
      if (options.schema) {
        const result = options.schema.safeParse(body);
        if (!result.success) {
          const first = result.error.issues[0];
          const msg = first ? `${first.path.join(".") || "body"}: ${first.message}` : "Invalid request.";
          throw new AppError({ code: "bad_request", status: 400, message: msg });
        }
        parsed = result.data;
      } else {
        parsed = body as TBody;
      }

      if (session && (baseLimit.scope === "session" || baseLimit.scope === "both")) {
        await rateLimitOrThrow({
          key: `${route}:session:${String(baseLimit.windowSec)}:${session.id}`,
          max: sessionMax,
          windowSec: baseLimit.windowSec,
          requestId,
        });
      }

      // Spend gate before paid Sarvam calls (enforces kill switch + daily cap + shared bucket).
      // Fails closed when Supabase is unavailable.
      if (options.sarvamBucket) {
        await spendGateOrThrow(options.sarvamBucket, requestId);
      }

      await handler({ req, res, requestId, session: session as SessionRecord, ip }, parsed);
    } catch (err) {
      const safe = toSafeError(err, requestId);
      if (safe.retryAfterSec) res.setHeader("Retry-After", String(safe.retryAfterSec));
      console.error(`[api] ${requestId} ${err instanceof AppError ? err.code : "internal_error"}`);
      sendJson(res, safe.status, safe.body, requestId);
    }
  };
}
