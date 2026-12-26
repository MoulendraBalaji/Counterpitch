import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { resetMemoryRedis } from "../../api/_lib/redis.ts";
import { rateLimitOrThrow, spendGateOrThrow } from "../../api/_lib/limits.ts";
import { withJsonHandler } from "../../api/_lib/http.ts";
import { makeRequest, makeResponse, jsonBody } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

function setup(overrides: Record<string, string> = {}): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.UPSTASH_REDIS_REST_URL = "";
  process.env.UPSTASH_REDIS_REST_TOKEN = "";
  process.env.DAILY_GLOBAL_CAP = "3";
  process.env.KILL_SWITCH = "0";
  process.env.SARVAM_BUCKET_CHAT_MAX = "2";
  process.env.RATE_LIMIT_SESSION_MAX = "30";
  for (const [k, v] of Object.entries(overrides)) process.env[k] = v;
  resetEnvForTests();
  resetMemoryRedis();
}

describe("limits and spend guard", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup();
  });

  it("enforces per-key fixed window limit", async () => {
    await rateLimitOrThrow({ key: "test:1", max: 2, windowSec: 60, requestId: "r1" });
    await rateLimitOrThrow({ key: "test:1", max: 2, windowSec: 60, requestId: "r2" });
    await expect(
      rateLimitOrThrow({ key: "test:1", max: 2, windowSec: 60, requestId: "r3" }),
    ).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("enforces global daily spend cap and shared bucket", async () => {
    await spendGateOrThrow("chat", "r1");
    await spendGateOrThrow("chat", "r2");
    // bucket max=2 reached before daily cap=3
    await expect(spendGateOrThrow("chat", "r3")).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("kill switch blocks paid calls immediately", async () => {
    setup({ KILL_SWITCH: "1" });
    await expect(spendGateOrThrow("chat", "r1")).rejects.toMatchObject({ code: "spend_limit", status: 503 });
  });

  it("refuses paid calls when Redis is unavailable in live mode", async () => {
    setup({ SARVAM_MOCK: "0", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" });
    const handler = withJsonHandler(
      { allowedMethods: ["POST"], requireSession: false, createSessionIfMissing: false, sarvamBucket: "chat" },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const mock = makeResponse();
    await handler(makeRequest({
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: {},
    }), mock.res);
    expect(mock.statusCode).toBe(503);
    expect(jsonBody(mock).error?.code).toBe("service_unavailable");
    expect(mock.body).not.toContain("Redis");
  });

  it("rejects requests when exceeded session limit", async () => {
    setup({ RATE_LIMIT_SESSION_MAX: "1" });
    // Bootstrap a session first (doesn't count against session limit since no session yet)
    const boot = withJsonHandler(
      { allowedMethods: ["POST"], requireSession: false, createSessionIfMissing: true },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const bootRes = makeResponse();
    await boot(makeRequest({
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: {},
    }), bootRes.res);
    const cookie = bootRes.headers["set-cookie"]?.split(";")[0] ?? "";

    const handler = withJsonHandler(
      { allowedMethods: ["POST"], rateLimit: { max: 5, windowSec: 60, scope: "session" } },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.1.1.1" };
    const first = makeResponse();
    await handler(makeRequest({ method: "POST", headers, body: {} }), first.res);
    expect(first.statusCode).toBe(200);

    const second = makeResponse();
    await handler(makeRequest({ method: "POST", headers, body: {} }), second.res);
    expect(second.statusCode).toBe(429);
  });
});

