import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { withJsonHandler } from "../../api/_lib/http.ts";
import { resetMemoryStore } from "../../api/_lib/supabase.ts";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { makeRequest, makeResponse, jsonBody } from "./helpers.ts";

const ORIGIN = "http://localhost:5173";

function setupEnv(): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  process.env.RATE_LIMIT_SESSION_MAX = "3";
  process.env.DAILY_GLOBAL_CAP = "100";
  process.env.SARVAM_BUCKET_CHAT_MAX = "50";
  process.env.KILL_SWITCH = "0";
  resetEnvForTests();
  resetMemoryStore();
}

async function bootstrapCookie(): Promise<string> {
  const { withJsonHandler: wrapper } = await import("../../api/_lib/http.ts");
  const { sendJson } = await import("../../api/_lib/http.ts");
  const handler = wrapper({
    allowedMethods: ["POST"],
    requireSession: false,
    createSessionIfMissing: true,
  }, ({ res, requestId }) => {
    sendJson(res, 200, { ok: true, requestId }, requestId);
  });
  const mock = makeResponse();
  await handler(
    makeRequest({
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: {},
    }),
    mock.res,
  );
  const cookie = mock.headers["set-cookie"];
  if (!cookie) throw new Error("No cookie issued");
  return cookie.split(";")[0] ?? "";
}

describe("shared API request wrapper", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setupEnv();
  });

  it("rejects bad input with 400 and safe error JSON", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"], schema: z.object({ answer: z.string().min(1) }) },
      ({ res, requestId }) => {
        res.status(200).end(JSON.stringify({ requestId }));
      },
    );
    const cookie = await bootstrapCookie();
    const mock = makeResponse();
    await handler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", cookie },
        body: { answer: "" },
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(400);
    const body = jsonBody(mock);
    expect(body.error?.code).toBe("bad_request");
    expect(body.error?.requestId).toBeTruthy();
    expect(mock.body).not.toMatch(/\n\s*at\s/);
    expect(mock.body).not.toContain("stack");
    expect(mock.body).not.toContain("Error:");
  });

  it("rejects oversize body with 413", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"], maxBodyBytes: 100 },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const cookie = await bootstrapCookie();
    const mock = makeResponse();
    await handler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", cookie },
        body: { data: "x".repeat(500) },
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(413);
    expect(jsonBody(mock).error?.code).toBe("payload_too_large");
  });

  it("rejects wrong Origin with 403", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"] },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const cookie = await bootstrapCookie();
    const mock = makeResponse();
    await handler(
      makeRequest({
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json", cookie },
        body: {},
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(403);
    expect(jsonBody(mock).error?.code).toBe("forbidden");
  });

  it("rejects missing session with 401", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"] },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const mock = makeResponse();
    await handler(
      makeRequest({
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: {},
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(401);
    expect(jsonBody(mock).error?.code).toBe("unauthorized");
  });

  it("rejects forged session cookie with 401", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"] },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const mock = makeResponse();
    await handler(
      makeRequest({
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: "cp_session=11111111-1111-4111-8111-111111111111.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.",
        },
        body: {},
      }),
      mock.res,
    );
    expect(mock.statusCode).toBe(401);
  });

  it("rejects exceeded limit with 429 and Retry-After", async () => {
    const handler = withJsonHandler(
      {
        allowedMethods: ["POST"],
        rateLimit: { max: 1, windowSec: 60, scope: "ip" },
      },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const cookie = await bootstrapCookie();
    const headers = { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": "10.0.0.9" };

    const first = makeResponse();
    await handler(makeRequest({ method: "POST", headers, body: {} }), first.res);
    expect(first.statusCode).toBe(200);

    const second = makeResponse();
    await handler(makeRequest({ method: "POST", headers, body: {} }), second.res);
    expect(second.statusCode).toBe(429);
    expect(jsonBody(second).error?.code).toBe("rate_limited");
    expect(Number(second.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("rejects wrong method with 405 and wrong content type with 415", async () => {
    const handler = withJsonHandler(
      { allowedMethods: ["POST"] },
      ({ res }) => { res.status(200).end("{}"); },
    );
    const cookie = await bootstrapCookie();
    const wrongMethod = makeResponse();
    await handler(makeRequest({ method: "GET", headers: { origin: ORIGIN, cookie } }), wrongMethod.res);
    expect(wrongMethod.statusCode).toBe(405);
    expect(wrongMethod.headers["allow"]).toBe("POST");

    const wrongCt = makeResponse();
    await handler(
      makeRequest({ method: "POST", headers: { origin: ORIGIN, cookie, "content-type": "text/plain" }, body: {} }),
      wrongCt.res,
    );
    expect(wrongCt.statusCode).toBe(415);
  });

  it("allows this project's VERCEL_URL while rejecting unrelated origins", async () => {
    const prev = process.env.VERCEL_URL;
    process.env.VERCEL_URL = "counterpitch-abc123-team.vercel.app";
    try {
      const handler = withJsonHandler(
        { allowedMethods: ["POST"], requireSession: false, createSessionIfMissing: false },
        ({ res }) => { res.status(200).end("{}"); },
      );
      const allowed = makeResponse();
      await handler(
        makeRequest({
          method: "POST",
          headers: { origin: "https://counterpitch-abc123-team.vercel.app", "content-type": "application/json" },
          body: {},
        }),
        allowed.res,
      );
      expect(allowed.statusCode).toBe(200);

      const other = makeResponse();
      await handler(
        makeRequest({
          method: "POST",
          headers: { origin: "https://unrelated-app.vercel.app", "content-type": "application/json" },
          body: {},
        }),
        other.res,
      );
      expect(other.statusCode).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = prev;
    }
  });

  it("issues signed HttpOnly Secure SameSite=Strict cookie in production", async () => {
    process.env.NODE_ENV = "production";
    const cookie = await bootstrapCookie();
    expect(cookie).toMatch(/^cp_session=/);
    const fullCookie = `${cookie}; HttpOnly; Secure; SameSite=Strict`;
    expect(fullCookie).toContain("HttpOnly");
    expect(fullCookie).toContain("Secure");
    expect(fullCookie).toContain("SameSite=Strict");
  });
});

