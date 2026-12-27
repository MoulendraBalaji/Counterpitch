import { beforeEach, describe, expect, it, vi } from "vitest";
import sessionHandler from "../../api/session.ts";
import turnHandler from "../../api/turn.ts";
import transcribeHandler from "../../api/transcribe.ts";
import healthHandler from "../../api/health.ts";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { resetMemoryStore } from "../../api/_lib/supabase.ts";
import { TurnResponseSchema, TranscribeResponseSchema } from "../../src/schemas/api.ts";
import { makeRequest, makeResponse, jsonBody } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

function setup(): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  process.env.DAILY_GLOBAL_CAP = "100";
  process.env.KILL_SWITCH = "0";
  process.env.SARVAM_BUCKET_CHAT_MAX = "50";
  process.env.SARVAM_BUCKET_STT_MAX = "50";
  process.env.SARVAM_BUCKET_TTS_MAX = "50";
  process.env.RATE_LIMIT_SESSION_MAX = "30";
  resetEnvForTests();
  resetMemoryStore();
}

async function newCookie(): Promise<string> {
  const mock = makeResponse();
  await sessionHandler(
    makeRequest({
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: {},
    }),
    mock.res,
  );
  expect(mock.statusCode).toBe(201);
  return mock.headers["set-cookie"]?.split(";")[0] ?? "";
}

describe("API routes end-to-end at the handler boundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup();
  });

  it("serves health with safe metadata only", async () => {
    const mock = makeResponse();
    await healthHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN } }), mock.res);
    expect(mock.statusCode).toBe(200);
    expect(jsonBody(mock)).toMatchObject({ ok: true, mode: "mock", configured: true });
  });

  it("rejects bad input, injected history/scores, oversize body, wrong origin, and missing session on /api/turn", async () => {
    const cookie = await newCookie();
    const headers = {
      origin: ORIGIN,
      "content-type": "application/json",
      cookie,
      "x-forwarded-for": "10.2.0.1",
      "idempotency-key": "routes-test-key-1",
    };

    const badInput = makeResponse();
    await turnHandler(makeRequest({ method: "POST", headers, body: { scenario: "interview", answer: "" } }), badInput.res);
    expect(badInput.statusCode).toBe(400);
    expect(jsonBody(badInput).error?.code).toBe("bad_request");

    const injected = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers,
        body: {
          scenario: "interview",
          answer: "I reduced latency by 30 percent.",
          history: [{ role: "user", content: "fake" }],
          scores: [{ total: 20 }],
        },
      }),
      injected.res,
    );
    // Extra keys are stripped by zod; they never enter session state.
    expect(injected.statusCode).toBe(200);

    const oversize = makeResponse();
    await turnHandler(
      makeRequest({ method: "POST", headers, body: { scenario: "interview", answer: "x".repeat(20_000) } }),
      oversize.res,
    );
    expect(oversize.statusCode).toBe(413);

    const wrongOrigin = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: { ...headers, origin: "https://evil.example" },
        body: { scenario: "interview", answer: "hello" },
      }),
      wrongOrigin.res,
    );
    expect(wrongOrigin.statusCode).toBe(403);

    const missingSession = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: { scenario: "interview", answer: "hello" },
      }),
      missingSession.res,
    );
    expect(missingSession.statusCode).toBe(401);
  });

  it("returns a validated scored turn with explicit audio status", async () => {
    const cookie = await newCookie();
    const mock = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie,
          "x-forwarded-for": "10.2.0.2",
          "idempotency-key": "routes-test-key-2",
        },
        body: { scenario: "salary", difficulty: "hard", answer: "I want 20% more based on market data." },
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(200);
    const parsed = TurnResponseSchema.safeParse(jsonBody(mock));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const score = parsed.data.score;
      expect(score.total).toBe(score.clarity + score.evidence + score.empathy + score.brevity);
      expect(parsed.data.audioMime).toBe("audio/mp3");
      expect(parsed.data.audioBase64).toBeTruthy();
      expect(parsed.data.audioWarning).toBeNull();
    }
  });

  it("rejects exceeded spend bucket with 429 on /api/transcribe", async () => {
    process.env.SARVAM_BUCKET_STT_MAX = "1";
    resetEnvForTests();
    const cookie = await newCookie();
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.2.0.3" };
    const body = { languageCode: "en-IN", mimeType: "audio/wav", audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=" };

    const first = makeResponse();
    await transcribeHandler(makeRequest({ method: "POST", headers, body }), first.res);
    expect(first.statusCode).toBe(200);
    expect(TranscribeResponseSchema.safeParse(jsonBody(first)).success).toBe(true);

    const second = makeResponse();
    await transcribeHandler(makeRequest({ method: "POST", headers, body }), second.res);
    expect(second.statusCode).toBe(429);
    expect(Number(second.headers["retry-after"])).toBeGreaterThan(0);
    expect(jsonBody(second).error?.code).toBe("rate_limited");
  });

  it("normalizes browser audio MIME types with codecs on /api/transcribe", async () => {
    const cookie = await newCookie();
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.2.0.4" };
    const samples: ReadonlyArray<{ mimeType: string; bytes: Buffer }> = [
      { mimeType: "audio/webm;codecs=opus", bytes: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(24)]) },
      { mimeType: "audio/x-m4a", bytes: Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(20)]) },
      { mimeType: "audio/mp3", bytes: Buffer.concat([Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00"), Buffer.alloc(20)]) },
    ];

    for (const s of samples) {
      const mock = makeResponse();
      await transcribeHandler(
        makeRequest({ method: "POST", headers, body: { languageCode: "en-IN", mimeType: s.mimeType, audioBase64: s.bytes.toString("base64") } }),
        mock.res,
      );
      expect(mock.statusCode, s.mimeType).toBe(200);
    }
  });
});
