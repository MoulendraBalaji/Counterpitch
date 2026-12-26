import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { resetCircuitsForTests, synthesizeSpeech, transcribeAudio } from "../../api/_lib/sarvam.ts";

function setup(): void {
  process.env.SARVAM_MOCK = "0";
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_API_SUBSCRIPTION_KEY = "sk_test_dummy_key_for_unit_tests_only";
  process.env.SARVAM_BASE_URL = "https://api.sarvam.ai";
  process.env.SARVAM_STT_MODEL = "saaras:v3";
  process.env.SARVAM_TTS_MODEL = "bulbul:v3";
  resetEnvForTests();
  resetCircuitsForTests();
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("Sarvam client", () => {
  beforeEach(setup);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retries 503 at most twice and succeeds on third attempt", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "overload" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "overload" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ audios: ["AAAA"] }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await synthesizeSpeech({ text: "Hello", languageCode: "en-IN" });
    expect(res.audioBase64).toBe("AAAA");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never retries 402", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: { message: "no credits" } }, 402));
    vi.stubGlobal("fetch", fetchMock);

    await expect(synthesizeSpeech({ text: "Hello", languageCode: "en-IN" }))
      .rejects.toMatchObject({ code: "spend_limit", status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("obeys Retry-After on 429 and caps retries at 2", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: { message: "slow down" } }, 429, { "retry-after": "0" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(synthesizeSpeech({ text: "Hi", languageCode: "en-IN" }))
      .rejects.toMatchObject({ code: "rate_limited", status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it("opens circuit breaker after repeated failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: { message: "overload" } }, 503));
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 2; i++) {
      await expect(synthesizeSpeech({ text: "Hi", languageCode: "en-IN" })).rejects.toBeDefined();
    }
    const callsBefore = fetchMock.mock.calls.length;
    await expect(synthesizeSpeech({ text: "Hi", languageCode: "en-IN" }))
      .rejects.toMatchObject({ code: "service_unavailable" });
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("validates STT response with zod and rejects unreadable output", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ unexpected: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(transcribeAudio({
      audio: Buffer.from("RIFF0000"),
      mimeType: "audio/wav",
      fileName: "clip.wav",
      languageCode: "en-IN",
    })).rejects.toMatchObject({ code: "upstream_error", status: 502 });
  });

  it("uses SARVAM_MOCK=1 without network calls", async () => {
    process.env.SARVAM_MOCK = "1";
    resetEnvForTests();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const t = await transcribeAudio({
      audio: Buffer.from("RIFF0000"),
      mimeType: "audio/wav",
      fileName: "clip.wav",
      languageCode: "en-IN",
    });
    expect(t.transcript).toContain("migration");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
