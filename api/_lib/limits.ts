import type { VercelRequest } from "./vercel-types.js";
import { AppError } from "./errors.js";
import { getEnv, isKillSwitchOn } from "./env.js";
import { requireRedisForPaidCalls } from "./redis.js";
import { readHeader } from "./request.js";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetSec: number;
  limit: number;
}

const RATE_LIMIT_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local windowSec = tonumber(ARGV[2])
local current = redis.call("INCR", key)
if current == 1 then
  redis.call("EXPIRE", key, windowSec)
end
local ttl = redis.call("TTL", key)
if ttl < 0 then ttl = windowSec end
local remaining = limit - current
if remaining < 0 then remaining = 0 end
local allowed = 0
if current <= limit then allowed = 1 end
return {allowed, remaining, ttl}
`;

function utcDayKey(): string {
  const d = new Date();
  const y = String(d.getUTCFullYear());
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function getClientIp(req: VercelRequest): string {
  const raw = readHeader(req, "x-forwarded-for");
  if (raw) {
    const first = raw.split(",")[0]?.trim();
    if (first && first.length <= 64) return first;
  }
  const realVal = readHeader(req, "x-real-ip");
  if (realVal && realVal.length <= 64) return realVal;
  return "unknown";
}

async function runFixedWindowLimit(key: string, max: number, windowSec: number): Promise<RateLimitResult> {
  const redis = await requireRedisForPaidCalls();
  const result = await redis.eval<[number, number], [number, number, number]>(RATE_LIMIT_LUA, [key], [max, windowSec]);
  const [allowed, remaining, resetSec] = result;
  return { allowed: allowed === 1, remaining, resetSec, limit: max };
}

export async function rateLimitOrThrow(opts: {
  key: string;
  max: number;
  windowSec: number;
  requestId: string;
}): Promise<RateLimitResult> {
  const result = await runFixedWindowLimit(`rl:${opts.key}`, opts.max, opts.windowSec);
  if (!result.allowed) {
    throw new AppError({
      code: "rate_limited",
      status: 429,
      message: "Too many requests. Please slow down and try again shortly.",
      retryAfterSec: result.resetSec,
    });
  }
  return result;
}

export type SarvamBucket = "stt" | "tts" | "chat";

function bucketMax(bucket: SarvamBucket): number {
  const env = getEnv();
  switch (bucket) {
    case "stt": return env.SARVAM_BUCKET_STT_MAX;
    case "tts": return env.SARVAM_BUCKET_TTS_MAX;
    case "chat": return env.SARVAM_BUCKET_CHAT_MAX;
  }
}

/**
 * Enforces (1) kill switch, (2) global daily cap, (3) per-API shared bucket.
 * MUST be called before any paid Sarvam call. Fails closed if Redis is down.
 */
export async function spendGateOrThrow(bucket: SarvamBucket, requestId: string): Promise<void> {
  if (isKillSwitchOn()) {
    throw new AppError({
      code: "spend_limit",
      status: 503,
      message: "Voice service is temporarily paused.",
    });
  }

  const env = getEnv();
  // Global daily cap (shared across all users) â€” spend guard.
  const dayKey = `spend:daily:${utcDayKey()}`;
  const daily = await runFixedWindowLimit(dayKey, env.DAILY_GLOBAL_CAP, 60 * 60 * 24);
  if (!daily.allowed) {
    console.warn(`[spend] ${requestId} daily cap reached`);
    throw new AppError({
      code: "spend_limit",
      status: 429,
      message: "Daily usage limit reached. Please try again later.",
      retryAfterSec: daily.resetSec,
    });
  }

  // Per-API shared bucket (conservative, below dashboard limit).
  const bucketKey = `spend:bucket:${bucket}`;
  const bucketResult = await runFixedWindowLimit(bucketKey, bucketMax(bucket), env.SARVAM_BUCKET_WINDOW_SEC);
  if (!bucketResult.allowed) {
    throw new AppError({
      code: "rate_limited",
      status: 429,
      message: "The voice service is busy. Please retry in a moment.",
      retryAfterSec: bucketResult.resetSec,
    });
  }
}

