import { Redis } from "@upstash/redis";
import { getEnv, isMockMode } from "./env.js";

export type RedisClient = Redis;

let client: RedisClient | null = null;

export function getRedis(): RedisClient | null {
  const env = getEnv();
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }
  if (!client) {
    client = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
  return client;
}

/**
 * Returns a Redis client or throws a typed error if unavailable.
 * For paid-call paths, callers MUST use this (fail closed).
 */
export async function requireRedis(): Promise<RedisClient> {
  const redis = getRedis();
  if (!redis) {
    // In mock mode, allow a missing redis ONLY for non-paid local dev? No: we still need limits.
    // But tests will inject a mock. Explicitly fail.
    throw new RedisUnavailableError("Redis is not configured.");
  }
  try {
    // Lightweight ping; Upstash supports PING via incr on a health key with short TTL or just get a sentinel.
    // Use a simple GET on a non-existent key to confirm connectivity.
    await redis.get("__health__");
    return redis;
  } catch (cause) {
    throw new RedisUnavailableError("Redis is unavailable.", cause);
  }
}

export class RedisUnavailableError extends Error {
  public readonly causeValue: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "RedisUnavailableError";
    this.causeValue = cause;
  }
}

/**
 * For tests/mock mode we can use an in-memory store. This is ONLY used when SARVAM_MOCK=1
 * AND no real Redis is configured. It keeps the same interface subset we use.
 */
class MemoryRedis {
  private store = new Map<string, { value: string; expiresAt: number | null }>();

  private now(): number {
    return Date.now();
  }

  private getEntry(key: string): { value: string; expiresAt: number | null } | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  get<T = string>(key: string): Promise<T | null> {
    const entry = this.getEntry(key);
    if (!entry) return Promise.resolve(null);
    try {
      return Promise.resolve(JSON.parse(entry.value) as T);
    } catch {
      return Promise.resolve(entry.value as unknown as T);
    }
  }

  set(key: string, value: unknown, opts?: { ex?: number }): Promise<"OK"> {
    const encoded = typeof value === "string" ? value : JSON.stringify(value);
    const expiresAt = opts?.ex ? this.now() + opts.ex * 1000 : null;
    this.store.set(key, { value: encoded, expiresAt });
    return Promise.resolve("OK");
  }

  del(key: string): Promise<number> {
    return Promise.resolve(this.store.delete(key) ? 1 : 0);
  }

  ttl(key: string): Promise<number> {
    const entry = this.getEntry(key);
    if (!entry || entry.expiresAt === null) return Promise.resolve(-1);
    const remaining = Math.ceil((entry.expiresAt - this.now()) / 1000);
    return Promise.resolve(remaining > 0 ? remaining : -2);
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  eval<TArgs extends unknown[], TData = unknown>(
    _script: string,
    keys: string[],
    args: TArgs,
  ): Promise<TData> {
    // Minimal support for our fixed rate-limit Lua script.
    // Script contract (see limits.ts): KEYS[1]=key ARGV[1]=limit ARGV[2]=windowSec
    // Returns [allowed(0/1), remaining, resetSec]
    const key = keys[0];
    if (!key) throw new Error("eval: missing key");
    const limit = Number(args[0]);
    const windowSec = Number(args[1]);
    const now = this.now();
    const entry = this.getEntry(key);
    let count = entry ? Number(entry.value) || 0 : 0;
    let expiresAt = entry?.expiresAt ?? null;
    if (expiresAt === null || expiresAt <= now) {
      count = 0;
      expiresAt = now + windowSec * 1000;
    }
    count += 1;
    this.store.set(key, { value: String(count), expiresAt });
    const remaining = Math.max(0, limit - count);
    const resetSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
    const allowed = count <= limit ? 1 : 0;
    return Promise.resolve([allowed, remaining, resetSec] as unknown as TData);
  }
}

let memory: MemoryRedis | null = null;

export function getMemoryRedis(): MemoryRedis {
  if (!memory) memory = new MemoryRedis();
  return memory;
}

export function resetMemoryRedis(): void {
  memory = null;
}

/**
 * Returns a usable redis-like client.
 * - Real Redis if configured.
 * - In-memory ONLY when SARVAM_MOCK=1 and no real Redis configured (local/tests).
 * - Otherwise null.
 */
export function getRedisOrMemory(): RedisClient | MemoryRedis | null {
  const real = getRedis();
  if (real) return real;
  if (isMockMode()) return getMemoryRedis();
  return null;
}

export async function requireRedisForPaidCalls(): Promise<RedisClient | MemoryRedis> {
  if (isMockMode()) {
    const r = getRedisOrMemory();
    if (!r) throw new RedisUnavailableError("Redis unavailable.");
    return r;
  }
  return requireRedis();
}
