import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = process.cwd();
const OUT_DIR = resolve(ROOT, "demo");
const RAW_DIR = resolve(OUT_DIR, "_raw");
const FINAL_MP4 = resolve(OUT_DIR, "counterpitch-demo.mp4");
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;

rmSync(RAW_DIR, { recursive: true, force: true });
mkdirSync(RAW_DIR, { recursive: true });

const server = spawn("npm.cmd", ["run", "preview", "--", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
  cwd: ROOT,
  shell: true,
  stdio: "ignore",
});

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Preview server did not start in time.");
}

async function wait(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

try {
  await waitForServer(BASE_URL);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: RAW_DIR, size: { width: 1280, height: 720 } },
    reducedMotion: "no-preference",
  });

  await context.addInitScript(() => {
    window.localStorage.setItem("cp-guided-done", "1");
    window.localStorage.setItem("cp-theme", "light");
  });

  const page = await context.newPage();
  const recordStartMs = Date.now();

  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        requestId: "demo-session",
        sessionId: "demo-id",
        createdAt: Date.now(),
      }),
    }),
  );

  await page.route("**/api/turn", async (route) => {
    await wait(1100);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        requestId: "demo-turn-1",
        transcript:
          "Based on market bands for this scope and the revenue project I led, I'm targeting 18% above base.",
        rebuttal:
          "An 18% bump is above our standard band. Can you show comparable offers or quantified revenue impact that justifies moving outside the range?",
        coaching:
          "Anchor on one concrete revenue number first, then offer a fallback like a sign-on bonus or 6-month review.",
        score: {
          clarity: 4,
          evidence: 3,
          empathy: 3,
          brevity: 4,
          total: 14,
          note: "Confident ask — bring one hard revenue figure next.",
        },
        audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=",
        audioMime: "audio/wav",
        audioWarning: null,
      }),
    });
  });

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /Who will push back\?/i }).waitFor({ state: "visible" });
  await page.evaluate(async () => { await document.fonts.ready; });
  // Ensure session pill resolved before counting the visible start.
  await wait(250);
  const contentStartSec = Math.max(0, (Date.now() - recordStartMs) / 1000 - 0.05);

  // Beat 1: Entry screen + subtle pointer drift over perspective dot floor
  await page.mouse.move(320, 260, { steps: 8 });
  await page.mouse.move(900, 320, { steps: 10 });
  await page.getByRole("button", { name: /The Wall, Salary/i }).click();
  await wait(500);
  await page.getByRole("button", { name: /Hindi \(हिन्दी\)/i }).click();
  await wait(550);

  // Beat 2: Practice studio (3D orb + persona badge + live expiry pill)
  await page.getByRole("button", { name: /Start sparring/i }).click();
  await page.getByRole("heading", { name: /Practice the answer/i }).waitFor({ state: "visible" });
  await wait(950);

  // Beat 3: Starter prompt -> LiveTranscriptPreview
  await page.locator(".starter-chip").first().scrollIntoViewIfNeeded();
  await page.locator(".starter-chip").first().click();
  await wait(700);

  // Beat 4: Submit -> TurnTracker coral volley ball while waiting
  await page.getByRole("button", { name: /Spar with me/i }).click();
  await page.locator(".turn-tracker").scrollIntoViewIfNeeded();
  await page.locator("[data-round='1']").waitFor({ state: "visible", timeout: 10_000 });
  await wait(250);

  // Beat 5: Reveal scored turn (bubbles + Scorecard 14/20 + Radar + Metric Bars + Audio player)
  await page.locator("[data-round='1'] .round-analytics").scrollIntoViewIfNeeded();
  await wait(2600);

  // Beat 6: Grand finale — SessionSummaryModal
  await page.evaluate(() => { window.scrollTo({ top: 0, behavior: "instant" }); });
  await wait(200);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "visible" });
  await wait(2600);

  const visibleDurSec = (Date.now() - recordStartMs) / 1000 - contentStartSec;
  await context.close();
  await browser.close();

  const files = readdirSync(RAW_DIR).filter((f) => f.endsWith(".webm"));
  if (!files[0]) throw new Error("No recorded webm file found.");
  const rawWebm = join(RAW_DIR, files[0]);

  // Fit visible story smoothly into exact 15.0s MP4 with zero blank opening frames
  const ptsFactor = visibleDurSec > 15 ? (14.95 / visibleDurSec) : (15.0 / Math.max(1, visibleDurSec));
  const clampedPts = Math.min(1.35, Math.max(0.55, ptsFactor)).toFixed(3);
  const ssArg = contentStartSec.toFixed(2);
  console.log({ contentStartSec: ssArg, visibleDurSec: visibleDurSec.toFixed(2), clampedPts });

  await new Promise((resolveDone, rejectDone) => {
    const ff = spawn("ffmpeg", [
      "-y",
      "-ss", ssArg,
      "-i", rawWebm,
      "-vf", `setpts=${clampedPts}*PTS,scale=1280:720:flags=lanczos,fps=30`,
      "-t", "15",
      "-c:v", "libx264",
      "-preset", "medium",
      "-crf", "22",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-an",
      FINAL_MP4,
    ], { stdio: "inherit" });
    ff.on("close", (code) => {
      if (code === 0) resolveDone();
      else rejectDone(new Error(`ffmpeg exited with code ${String(code)}`));
    });
  });

  console.log("DEMO VIDEO READY:", FINAL_MP4);
} finally {
  server.kill();
  try {
    rmSync(RAW_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Windows may briefly hold the temp file handle; harmless.
  }
}
