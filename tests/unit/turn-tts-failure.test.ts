import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as SarvamModule from "../../api/_lib/sarvam.ts";

vi.mock("../../api/_lib/sarvam.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof SarvamModule>();
  return {
    ...actual,
    synthesizeSpeech: vi.fn().mockRejectedValue(new Error("tts down")),
  };
});

import turnHandler from "../../api/turn.ts";
import sessionHandler from "../../api/session.ts";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { resetMemoryStore } from "../../api/_lib/supabase.ts";
import { TurnResponseSchema } from "../../src/schemas/api.ts";
import { makeRequest, makeResponse, jsonBody } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

describe("/api/turn TTS failure handling", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.APP_ORIGIN = ORIGIN;
    process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
    process.env.SARVAM_MOCK = "1";
    process.env.SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    process.env.DAILY_GLOBAL_CAP = "100";
    process.env.KILL_SWITCH = "0";
    process.env.SARVAM_BUCKET_CHAT_MAX = "50";
    process.env.SARVAM_BUCKET_TTS_MAX = "50";
    process.env.RATE_LIMIT_SESSION_MAX = "30";
    resetEnvForTests();
    resetMemoryStore();
  });

  it("returns the scored text and an explicit audioWarning instead of failing silently", async () => {
    const boot = makeResponse();
    await sessionHandler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: {},
      }),
      boot.res,
    );
    const cookie = boot.headers["set-cookie"]?.split(";")[0] ?? "";

    const mock = makeResponse();
    await turnHandler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie,
          "x-forwarded-for": "10.3.0.1",
          "idempotency-key": "tts-fallback-key-1",
        },
        body: { scenario: "interview", answer: "I owned the migration end to end." },
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(200);
    const parsed = TurnResponseSchema.safeParse(jsonBody(mock));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.audioBase64).toBeNull();
      expect(parsed.data.audioMime).toBeNull();
      expect(parsed.data.audioWarning).toContain("unavailable");
      expect(parsed.data.rebuttal).toBeTruthy();
      expect(parsed.data.score.total).toBeGreaterThanOrEqual(0);
    }
  });
});
