import { beforeEach, describe, expect, it } from "vitest";
import { resetEnvForTests } from "../../api/_lib/env.ts";
import { resetMemoryStore } from "../../api/_lib/supabase.ts";
import {
  appendTurn,
  createSession,
  getSession,
  makeSessionCookieValue,
  serializeCookie,
  verifySessionCookieValue,
} from "../../api/_lib/session.ts";
import { makeRequest, makeResponse } from "./helpers.ts";

function setup(): void {
  process.env.APP_ORIGIN = "http://localhost:5173";
  process.env.SESSION_SECRET = "test-secret-at-least-16-chars-long-123456";
  process.env.SARVAM_MOCK = "1";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  resetEnvForTests();
  resetMemoryStore();
}

describe("sessions", () => {
  beforeEach(setup);

  it("signs cookies and verifies tamper resistance", () => {
    const value = makeSessionCookieValue("11111111-1111-4111-8111-111111111111.0123456789abcdef0123456789abcdef");
    expect(verifySessionCookieValue(value)).toBeTruthy();
    const tampered = `${value.slice(0, -2)}ff`;
    expect(verifySessionCookieValue(tampered)).toBeNull();
    expect(verifySessionCookieValue("garbage")).toBeNull();
  });

  it("serializes HttpOnly, Secure, SameSite=Strict cookie", () => {
    const cookie = serializeCookie("cp_session", "abc.def", { maxAgeSec: 3600, secure: true });
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Max-Age=3600");
  });

  it("stores conversation and scores in Supabase with 1h expiry", async () => {
    const mock = makeResponse();
    const created = await createSession(mock.res);
    const cookie = mock.headers["set-cookie"]?.split(";")[0];
    expect(cookie).toBeTruthy();

    await appendTurn(created.id, { role: "user", content: "My answer" });
    await appendTurn(
      created.id,
      { role: "assistant", content: "My rebuttal" },
      { clarity: 4, evidence: 3, empathy: 3, brevity: 4, total: 14, note: "Good." },
      "interview",
    );

    const req = makeRequest({ headers: { cookie } });
    const loaded = await getSession(req);
    expect(loaded?.turns).toHaveLength(2);
    expect(loaded?.scores).toHaveLength(1);
    expect(loaded?.scores[0]?.total).toBe(14);
    expect(loaded?.scenario).toBe("interview");

    // Stored session has 1h expiry
    const { getMemoryStore } = await import("../../api/_lib/supabase.ts");
    const keyCheck = getMemoryStore().getSessionTtlForTests(created.id);
    expect(keyCheck).toBeGreaterThan(3500);
    expect(keyCheck).toBeLessThanOrEqual(3600);
  });

  it("does not accept browser-injected history or scores", async () => {
    const mock = makeResponse();
    await createSession(mock.res);
    const cookie = mock.headers["set-cookie"]?.split(";")[0] ?? "";
    const req = makeRequest({
      method: "POST",
      headers: { cookie, origin: "http://localhost:5173", "content-type": "application/json" },
      body: { scores: [{ total: 20 }], turns: [{ role: "user", content: "fake" }] },
    });
    const loaded = await getSession(req);
    expect(loaded?.scores).toHaveLength(0);
    expect(loaded?.turns).toHaveLength(0);
  });
});
