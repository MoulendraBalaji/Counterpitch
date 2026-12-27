import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import healthHandler from "../../api/health.ts";
import sessionHandler from "../../api/session.ts";
import stateHandler from "../../api/state.ts";
import transcribeHandler from "../../api/transcribe.ts";
import turnHandler from "../../api/turn.ts";
import { getEnv, resetEnvForTests } from "../../api/_lib/env.ts";
import { resetCircuitsForTests, synthesizeSpeech } from "../../api/_lib/sarvam.ts";
import { makeSessionCookieValue } from "../../api/_lib/session.ts";
import { getMemoryStore, resetMemoryStore } from "../../api/_lib/supabase.ts";
import { jsonBody, makeRequest, makeResponse } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

function setup(overrides: Record<string, string> = {}): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  process.env.DAILY_GLOBAL_CAP = "100";
  process.env.KILL_SWITCH = "0";
  process.env.SARVAM_BUCKET_CHAT_MAX = "100";
  process.env.SARVAM_BUCKET_STT_MAX = "100";
  process.env.SARVAM_BUCKET_TTS_MAX = "100";
  process.env.RATE_LIMIT_SESSION_MAX = "30";
  delete process.env.MAX_AUDIO_BYTES;
  delete process.env.SARVAM_CHAT_MODEL;
  delete process.env.RATE_LIMIT_IP_MAX;
  for (const [k, v] of Object.entries(overrides)) process.env[k] = v;
  resetEnvForTests();
  resetMemoryStore();
  resetCircuitsForTests();
}

async function createCookieForIp(ip: string): Promise<string> {
  const mock = makeResponse();
  await sessionHandler(
    makeRequest({
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": ip },
      body: {},
    }),
    mock.res,
  );
  expect(mock.statusCode).toBe(201);
  return mock.headers["set-cookie"]?.split(";")[0] ?? "";
}

function makeWavBase64(extraBytes = 32): string {
  const buf = Buffer.alloc(12 + extraBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVE", 8, "ascii");
  return buf.toString("base64");
}

describe("API hardening regressions (TDD)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("1. namespaces rate-limit keys so 30 session and health calls do not block the first turn", async () => {
    const sharedIp = "203.0.113.10";
    let lastCookie = "";
    for (let i = 0; i < 30; i += 1) {
      const h = makeResponse();
      await healthHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN, "x-forwarded-for": sharedIp } }), h.res);
      expect(h.statusCode).toBe(200);

      lastCookie = await createCookieForIp(sharedIp);
    }

    const turn = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: lastCookie,
          "x-forwarded-for": sharedIp,
          "idempotency-key": "turn-after-30-bootstraps",
        },
        body: { scenario: "interview", answer: "I cut latency by 40 percent." },
      }),
      turn.res,
    );
    expect(turn.statusCode).toBe(200);
  });

  it("2. allows 20 people on one shared IP to practise while keeping per-session limits strict", async () => {
    const sharedIp = "203.0.113.20";

    for (let i = 0; i < 20; i += 1) {
      const cookie = await createCookieForIp(sharedIp);

      const res = makeResponse();
      await turnHandler(
        makeRequest({
          method: "POST",
          headers: {
            origin: ORIGIN,
            "content-type": "application/json",
            cookie,
            "x-forwarded-for": sharedIp,
            "idempotency-key": `shared-ip-turn-${String(i).padStart(2, "0")}`,
          },
          body: { scenario: "interview", answer: `Answer from learner ${String(i)}.` },
        }),
        res.res,
      );
      expect(res.statusCode, `learner ${String(i)}`).toBe(200);
    }

    // Now enforce strict per-session limit on the first session.
    setup({ RATE_LIMIT_SESSION_MAX: "1" });
    const strictCookie = await createCookieForIp("203.0.113.21");
    const ok = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: strictCookie,
          "x-forwarded-for": "203.0.113.21",
          "idempotency-key": "strict-sess-001",
        },
        body: { scenario: "interview", answer: "First answer." },
      }),
      ok.res,
    );
    expect(ok.statusCode).toBe(200);

    const blocked = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: strictCookie,
          "x-forwarded-for": "203.0.113.21",
          "idempotency-key": "strict-sess-002",
        },
        body: { scenario: "interview", answer: "Second answer." },
      }),
      blocked.res,
    );
    expect(blocked.statusCode).toBe(429);
  });

  it("3. validates body with zod BEFORE charging daily cap or Sarvam bucket", async () => {
    setup({ DAILY_GLOBAL_CAP: "2", SARVAM_BUCKET_CHAT_MAX: "1", SARVAM_BUCKET_TTS_MAX: "1" });
    const cookie = await createCookieForIp("203.0.113.30");
    const headers = {
      origin: ORIGIN,
      "content-type": "application/json",
      cookie,
      "x-forwarded-for": "203.0.113.30",
      "idempotency-key": "zod-before-spend-01",
    };

    for (let i = 0; i < 4; i += 1) {
      const bad = makeResponse();
      await turnHandler(
        makeRequest({ method: "POST", headers, body: { scenario: "interview", answer: "" } }),
        bad.res,
      );
      expect(bad.statusCode).toBe(400);
    }

    const valid = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: { ...headers, "idempotency-key": "zod-before-spend-valid" },
        body: { scenario: "interview", answer: "Valid answer after bad bodies." },
      }),
      valid.res,
    );
    expect(valid.statusCode).toBe(200);
  });

  it("4. requires Idempotency-Key on /api/turn and appends parallel turns atomically with lock", async () => {
    const cookie = await createCookieForIp("203.0.113.40");
    const baseHeaders = {
      origin: ORIGIN,
      "content-type": "application/json",
      cookie,
      "x-forwarded-for": "203.0.113.40",
    };

    const missingKey = makeResponse();
    await turnHandler(
      makeRequest({ method: "POST", headers: baseHeaders, body: { scenario: "interview", answer: "No key." } }),
      missingKey.res,
    );
    expect(missingKey.statusCode).toBe(400);

    // Parallel requests with the SAME idempotency key must not duplicate turns.
    const dupA = makeResponse();
    const dupB = makeResponse();
    await Promise.all([
      turnHandler(
        makeRequest({
          method: "POST",
          headers: { ...baseHeaders, "idempotency-key": "same-key-12345" },
          body: { scenario: "interview", answer: "Same key answer." },
        }),
        dupA.res,
      ),
      turnHandler(
        makeRequest({
          method: "POST",
          headers: { ...baseHeaders, "idempotency-key": "same-key-12345" },
          body: { scenario: "interview", answer: "Same key answer." },
        }),
        dupB.res,
      ),
    ]);
    const statuses = [dupA.statusCode, dupB.statusCode].sort();
    expect([200, 409]).toContain(statuses[1]);
    expect(statuses).toContain(200);

    const stateAfterDup = makeResponse();
    await stateHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN, cookie } }), stateAfterDup.res);
    expect(jsonBody(stateAfterDup).turns).toBe(2);

    // Parallel requests with DIFFERENT idempotency keys must both be preserved (no lost update).
    const diffA = makeResponse();
    const diffB = makeResponse();
    await Promise.all([
      turnHandler(
        makeRequest({
          method: "POST",
          headers: { ...baseHeaders, "idempotency-key": "diff-key-alpha-1" },
          body: { scenario: "interview", answer: "Parallel answer A." },
        }),
        diffA.res,
      ),
      turnHandler(
        makeRequest({
          method: "POST",
          headers: { ...baseHeaders, "idempotency-key": "diff-key-beta-2" },
          body: { scenario: "interview", answer: "Parallel answer B." },
        }),
        diffB.res,
      ),
    ]);
    expect(diffA.statusCode).toBe(200);
    expect(diffB.statusCode).toBe(200);

    const stateAfterDiff = makeResponse();
    await stateHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN, cookie } }), stateAfterDiff.res);
    expect(jsonBody(stateAfterDiff).turns).toBe(6);
  });

  it("5. returns 503 (not 401) when the session store fails for a validly signed cookie", async () => {
    const id = "11111111-1111-4111-8111-111111111111.0123456789abcdef0123456789abcdef";
    const cookie = `cp_session=${encodeURIComponent(makeSessionCookieValue(id))}`;
    vi.spyOn(getMemoryStore(), "getSessionRecord").mockRejectedValueOnce(new Error("db timeout"));

    const res = makeResponse();
    await stateHandler(
      makeRequest({ method: "GET", headers: { origin: ORIGIN, cookie, "x-forwarded-for": "203.0.113.50" } }),
      res.res,
    );
    expect(res.statusCode).toBe(503);
    expect(jsonBody(res).error?.code).toBe("service_unavailable");
  });

  it("6. checks audio file signatures and aligns audio/body size limits", async () => {
    const cookie = await createCookieForIp("203.0.113.60");
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "203.0.113.60" };

    // Spoofed text pretending to be WAV
    const fakeWav = makeResponse();
    await transcribeHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", mimeType: "audio/wav", audioBase64: Buffer.from("<html>not really audio at all!</html>").toString("base64") },
      }),
      fakeWav.res,
    );
    expect(fakeWav.statusCode).toBe(400);

    // Valid WAV signature claiming to be WebM
    const mismatch = makeResponse();
    await transcribeHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", mimeType: "audio/webm", audioBase64: makeWavBase64() },
      }),
      mismatch.res,
    );
    expect(mismatch.statusCode).toBe(400);

    // Valid WAV passes
    const valid = makeResponse();
    await transcribeHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", mimeType: "audio/wav", audioBase64: makeWavBase64() },
      }),
      valid.res,
    );
    expect(valid.statusCode).toBe(200);

    // Audio limit fits safely inside Vercel's 4.5 MB JSON body cap after base64 expansion.
    const maxAudio = getEnv().MAX_AUDIO_BYTES;
    const maxBase64 = Math.ceil(maxAudio / 3) * 4;
    expect(maxBase64 + 1024).toBeLessThan(4_500_000);
  });

  it("7. configures maxDuration in vercel.json, respects turn deadline, and ignores 429 for circuit breaker", async () => {
    const vercelCfg = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8")) as {
      functions?: Record<string, { maxDuration?: number }>;
    };
    expect(vercelCfg.functions?.["api/turn.ts"]?.maxDuration).toBeGreaterThanOrEqual(20);
    expect(vercelCfg.functions?.["api/transcribe.ts"]?.maxDuration).toBeGreaterThanOrEqual(20);

    // 429 must NOT trip the circuit breaker.
    process.env.SARVAM_MOCK = "0";
    process.env.SARVAM_API_SUBSCRIPTION_KEY = "sk_test_dummy_key_for_unit_tests_only";
    resetEnvForTests();
    resetCircuitsForTests();

    let call = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      call += 1;
      if (call <= 9) {
        return Promise.resolve(new Response(JSON.stringify({ error: { message: "rate" } }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "0" },
        }));
      }
      return Promise.resolve(new Response(JSON.stringify({ audios: ["AAAA"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    });
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 3; i += 1) {
      await expect(synthesizeSpeech({ text: "Hi", languageCode: "en-IN" }))
        .rejects.toMatchObject({ code: "rate_limited", status: 429 });
    }
    const ok = await synthesizeSpeech({ text: "Hi", languageCode: "en-IN" });
    expect(ok.audioBase64).toBe("AAAA");

    // Exhausted deadline fails fast without retrying.
    await expect(synthesizeSpeech({ text: "Hi", languageCode: "en-IN", deadlineMs: Date.now() - 10 }))
      .rejects.toMatchObject({ code: "upstream_timeout", status: 504 });
  });

  it("8. schedules cp_cleanup_expired in a migration and keeps .env.example aligned with code defaults", () => {
    const migrations = readdirSync(resolve(process.cwd(), "supabase/migrations"))
      .map((f) => readFileSync(resolve(process.cwd(), "supabase/migrations", f), "utf8"))
      .join("\n");
    expect(migrations).toMatch(/cron\.schedule[\s\S]*cp_cleanup_expired/);

    const envExample = new Map<string, string>();
    for (const line of readFileSync(resolve(process.cwd(), ".env.example"), "utf8").split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m && m[1]) envExample.set(m[1], m[2] ?? "");
    }
    const env = getEnv();
    expect(envExample.get("SARVAM_CHAT_MODEL")).toBe(env.SARVAM_CHAT_MODEL);
    expect(envExample.get("SARVAM_STT_MODEL")).toBe(env.SARVAM_STT_MODEL);
    expect(envExample.get("SARVAM_TTS_MODEL")).toBe(env.SARVAM_TTS_MODEL);
    expect(Number(envExample.get("RATE_LIMIT_IP_MAX"))).toBe(env.RATE_LIMIT_IP_MAX);
    expect(Number(envExample.get("RATE_LIMIT_SESSION_MAX"))).toBe(env.RATE_LIMIT_SESSION_MAX);
    expect(Number(envExample.get("MAX_AUDIO_BYTES"))).toBe(env.MAX_AUDIO_BYTES);
  });
});
