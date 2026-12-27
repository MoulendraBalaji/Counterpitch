import type { VercelRequest } from "./vercel-types.js";
import { AppError } from "./errors.js";
import { getEnv, isKillSwitchOn } from "./env.js";
import { requireStoreForPaidCalls } from "./supabase.js";
import { readHeader } from "./request.js";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetSec: number;
  limit: number;
}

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
  const store = await requireStoreForPaidCalls();
  const result = await store.checkRateLimit(key, max, windowSec);
  return { allowed: result.allowed, remaining: result.remaining, resetSec: result.resetSec, limit: max };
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

export type SarvamBucket = "stt" | "tts" | "chat" | "prism" | "translate" | "dictate" | "docai";

function bucketMax(bucket: SarvamBucket): number {
  const env = getEnv();
  switch (bucket) {
    case "stt": return env.SARVAM_BUCKET_STT_MAX;
    case "tts": return env.SARVAM_BUCKET_TTS_MAX;
    case "chat": return env.SARVAM_BUCKET_CHAT_MAX;
    case "prism": return env.SARVAM_BUCKET_PRISM_MAX;
    case "translate": return env.SARVAM_BUCKET_TRANSLATE_MAX;
    case "dictate": return env.SARVAM_BUCKET_DICTATE_MAX;
    case "docai": return env.SARVAM_BUCKET_DOCAI_MAX;
  }
}

/**
 * Enforces (1) kill switch, (2) global daily cap, (3) per-API shared bucket.
 * MUST be called before any paid Sarvam call. Fails closed if Supabase is down.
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
  const dayKey = `spend:daily:${utcDayKey()}`;
  const bucketKey = `spend:bucket:${bucket}`;
  // Run daily cap and shared bucket checks in parallel (still fails closed before any paid call).
  const [daily, bucketResult] = await Promise.all([
    runFixedWindowLimit(dayKey, env.DAILY_GLOBAL_CAP, 60 * 60 * 24),
    runFixedWindowLimit(bucketKey, bucketMax(bucket), env.SARVAM_BUCKET_WINDOW_SEC),
  ]);
  if (!daily.allowed) {
    console.warn(`[spend] ${requestId} daily cap reached`);
    throw new AppError({
      code: "spend_limit",
      status: 429,
      message: "Daily usage limit reached. Please try again later.",
      retryAfterSec: daily.resetSec,
    });
  }
  if (!bucketResult.allowed) {
    throw new AppError({
      code: "rate_limited",
      status: 429,
      message: "The voice service is busy. Please retry in a moment.",
      retryAfterSec: bucketResult.resetSec,
    });
  }
}
