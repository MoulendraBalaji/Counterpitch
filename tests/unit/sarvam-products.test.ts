import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as SarvamModule from "../../api/_lib/sarvam.ts";

vi.mock("../../api/_lib/sarvam.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof SarvamModule>();
  return {
    ...actual,
    dictateAudio: vi.fn(actual.dictateAudio),
  };
});

import documentHandler from "../../api/document.ts";
import healthHandler from "../../api/health.ts";
import sessionHandler from "../../api/session.ts";
import transcribeHandler from "../../api/transcribe.ts";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import {
  dictateAudio,
  getDocumentJobResult,
  resetCircuitsForTests,
  startDocumentParseJob,
  synthesizeSpeech,
} from "../../api/_lib/sarvam.ts";
import { resetMemoryStore } from "../../api/_lib/supabase.ts";
import { DocumentResponseSchema, TranscribeResponseSchema } from "../../src/schemas/api.ts";
import { jsonBody, makeRequest, makeResponse } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

function validWavBase64(): string {
  const buf = Buffer.alloc(44);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(0, 40);
  return buf.toString("base64");
}

function validPdfBase64(): string {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n", "ascii").toString("base64");
}

function setup(overrides: Record<string, string> = {}): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.SARVAM_CHAT_ENDPOINT = "/v2/chat/completions";
  process.env.SARVAM_ORG_ID = "";
  process.env.SARVAM_WORKSPACE_ID = "";
  process.env.SARVAM_AGENT_APP_ID = "";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  process.env.DAILY_GLOBAL_CAP = "100";
  process.env.KILL_SWITCH = "0";
  process.env.SARVAM_BUCKET_STT_MAX = "50";
  process.env.SARVAM_BUCKET_DICTATE_MAX = "50";
  process.env.SARVAM_BUCKET_DOCAI_MAX = "50";
  process.env.RATE_LIMIT_SESSION_MAX = "30";
  for (const [k, v] of Object.entries(overrides)) process.env[k] = v;
  resetEnvForTests();
  resetMemoryStore();
  resetCircuitsForTests();
}

async function newCookie(): Promise<string> {
  const mock = makeResponse();
  await sessionHandler(
    makeRequest({ method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: {} }),
    mock.res,
  );
  return mock.headers["set-cookie"]?.split(";")[0] ?? "";
}

describe("All Sarvam AI products integration", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    setup();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("calls POST /v2/dictate and parses text transcript", async () => {
    setup({ SARVAM_MOCK: "0", SARVAM_API_SUBSCRIPTION_KEY: "sk_test_dummy_key_only" });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      text: "Cleaned dictation transcript.",
      language_code: "en-IN",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const out = await dictateAudio({
      audio: Buffer.from("RIFF0000WAVE", "ascii"),
      mimeType: "audio/wav",
      fileName: "clip.wav",
      languageCode: "en-IN",
    });
    expect(out.transcript).toBe("Cleaned dictation transcript.");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/v2/dictate");
  });

  it("supports sttMode=dictate on /api/transcribe and falls back to Saaras on dictate failure", async () => {
    const cookie = await newCookie();
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.20.0.1" };

    // Mock happy path with Dictate.
    const okRes = makeResponse();
    await transcribeHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", mimeType: "audio/wav", audioBase64: validWavBase64(), sttMode: "dictate" },
      }),
      okRes.res,
    );
    expect(okRes.statusCode).toBe(200);
    const parsedOk = TranscribeResponseSchema.parse(jsonBody(okRes));
    expect(parsedOk.mode).toBe("dictate");
    expect(parsedOk.transcript.length).toBeGreaterThan(5);

    // Force fallback when Dictate fails -> Saaras transcribe succeeds.
    vi.mocked(dictateAudio).mockRejectedValueOnce(new Error("dictate down"));
    const fbRes = makeResponse();
    await transcribeHandler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.20.0.2" },
        body: { languageCode: "en-IN", mimeType: "audio/wav", audioBase64: validWavBase64(), sttMode: "dictate" },
      }),
      fbRes.res,
    );
    expect(fbRes.statusCode).toBe(200);
    const parsedFb = TranscribeResponseSchema.parse(jsonBody(fbRes));
    expect(parsedFb.mode).toBe("transcribe");
    expect(parsedFb.transcript).toBe("I led the migration and reduced downtime by 30 percent.");
  });

  it("sends lowercase Content Studio speaker and clamped pace to Bulbul TTS", async () => {
    setup({ SARVAM_MOCK: "0", SARVAM_API_SUBSCRIPTION_KEY: "sk_test_dummy_key_only" });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      audios: ["AAAA"],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await synthesizeSpeech({ text: "Hello there.", languageCode: "en-IN", speaker: "Priya", pace: 1.5 });
    const raw = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body;
    const body = JSON.parse(raw as string) as { speaker: string; pace: number };
    expect(body.speaker).toBe("priya");
    expect(body.pace).toBe(1.15);
  });

  it("starts and polls Document AI parse jobs", async () => {
    setup({ SARVAM_MOCK: "0", SARVAM_API_SUBSCRIPTION_KEY: "sk_test_dummy_key_only" });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ job_id: "doc-123" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "completed" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ markdown: "Staff Engineer — TypeScript" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const created = await startDocumentParseJob({
      pdf: Buffer.from("%PDF-1.4\n", "ascii"),
      fileName: "jd.pdf",
      languageCode: "en-IN",
    });
    expect(created.jobId).toBe("doc-123");
    const result = await getDocumentJobResult({ jobId: created.jobId });
    expect(result.status).toBe("completed");
    expect(result.text).toBe("Staff Engineer — TypeScript");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/doc-ai/v1/job/parse");
  });

  it("validates %PDF- signature, parses in mock mode, and enforces docai bucket on /api/document", async () => {
    setup({ SARVAM_BUCKET_DOCAI_MAX: "1" });
    const cookie = await newCookie();
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.20.0.3" };

    // Reject non-PDF spoofed bytes.
    const badRes = makeResponse();
    await documentHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", pdfBase64: Buffer.from("NOT_A_PDF_FILE_CONTENT_1234567890123456", "ascii").toString("base64") },
      }),
      badRes.res,
    );
    expect(badRes.statusCode).toBe(400);

    // Valid PDF succeeds once.
    const okRes = makeResponse();
    await documentHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", pdfBase64: validPdfBase64() },
      }),
      okRes.res,
    );
    expect(okRes.statusCode).toBe(200);
    const parsed = DocumentResponseSchema.parse(jsonBody(okRes));
    expect(parsed.status).toBe("completed");
    expect(parsed.text).toContain("Senior Backend Engineer");

    // Second PDF hits docai bucket cap -> 429.
    const limited = makeResponse();
    await documentHandler(
      makeRequest({
        method: "POST",
        headers,
        body: { languageCode: "en-IN", pdfBase64: validPdfBase64() },
      }),
      limited.res,
    );
    expect(limited.statusCode).toBe(429);
  });

  it("reports non-secret Sarvam product flags on GET /api/health", async () => {
    const res1 = makeResponse();
    await healthHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN } }), res1.res);
    expect(res1.statusCode).toBe(200);
    const body1 = jsonBody(res1) as { sarvam: Record<string, unknown> };
    expect(body1.sarvam.tokenFactory).toBe(true);
    expect(body1.sarvam.prism).toBe(true);
    expect(body1.sarvam.dictate).toBe(true);
    expect(body1.sarvam.documentAi).toBe(true);
    expect(body1.sarvam.contentStudio).toBe(true);
    expect(body1.sarvam.voiceAgentsConfigured).toBe(false);

    setup({
      SARVAM_ORG_ID: "org-1",
      SARVAM_WORKSPACE_ID: "ws-1",
      SARVAM_AGENT_APP_ID: "app-1",
    });
    const res2 = makeResponse();
    await healthHandler(makeRequest({ method: "GET", headers: { origin: ORIGIN } }), res2.res);
    const body2 = jsonBody(res2) as { sarvam: Record<string, unknown> };
    expect(body2.sarvam.voiceAgentsConfigured).toBe(true);
  });
});
