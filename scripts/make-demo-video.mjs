import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = process.cwd();
const OUT_DIR = resolve(ROOT, "demo");
const BUILD_DIR = resolve(OUT_DIR, "_build");
const FINAL_MP4 = resolve(OUT_DIR, "counterpitch-demo.mp4");
const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;
const W = 1280;
const H = 720;
const XFADE = 0.45;

// Load .env silently without ever printing secret values.
function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnv(resolve(ROOT, ".env"));
loadEnv(resolve(ROOT, ".env.local"));

const API_KEY = process.env.SARVAM_API_SUBSCRIPTION_KEY || process.env.SARVAM_API_KEY || "";
const BASE_API = (process.env.SARVAM_BASE_URL || "https://api.sarvam.ai").replace(/\/+$/, "");
if (!API_KEY) {
  console.error("Missing SARVAM_API_SUBSCRIPTION_KEY in .env/.env.local");
  process.exit(1);
}

rmSync(BUILD_DIR, { recursive: true, force: true });
mkdirSync(BUILD_DIR, { recursive: true });

const CHAPTERS = [
  {
    id: "01_hook",
    kind: "slide_intro",
    caption: "CounterPitch — Voice sparring powered by Sarvam AI",
    vo: "Most interview prep fails the second someone pushes back. Reading scripts doesn't teach you how to think out loud under pressure. Meet CounterPitch — voice sparring built on Sarvam AI.",
  },
  {
    id: "02_problem",
    kind: "slide_problem",
    caption: "The problem: scripts don't prepare you for live push-back",
    vo: "Job candidates, salary negotiators, and founders share the same gap. When the real question lands, answers turn vague, miss concrete numbers, or dodge the prompt — especially when practicing in a second language.",
  },
  {
    id: "03_landing",
    kind: "app_landing",
    caption: "3 opponents · 10 Indian languages plus English · 3 pressure levels",
    vo: "CounterPitch turns practice into a tight voice loop. Pick your opponent — The Grill for tech interviews, The Wall for salary talks, or The Sceptic for client pitches — across ten Indian languages plus English.",
  },
  {
    id: "04_settings",
    kind: "app_settings",
    caption: "Saaras or Dictate · Bulbul voice & pace · Document AI PDF · Mayura hints",
    vo: "Every round opens with a spoken question. Inside Round settings, switch between Saaras and Dictate, pick a Bulbul voice and pace, import a job description PDF with Document AI, or tap Hint in my language powered by Mayura Translate.",
  },
  {
    id: "05_prism_cap",
    kind: "app_turn_dodge",
    caption: "Sarvam Prism flags unanswered prompts & caps total at 10/20 server-side",
    vo: "When you submit, CounterPitch streams live stages over server-sent events. First, Sarvam Prism checks whether you actually answered the question. If you dodge it, the server caps your score at ten out of twenty, tells you why, highlights one thing to fix next, and promotes Retry as your main action.",
  },
  {
    id: "06_retry_compare",
    kind: "app_retry_compare",
    caption: "Retry the same prompt: 10/20 → 16/20 (+6 pts) with diff, radar & trend",
    vo: "Now watch the learning loop work. Retrying the same question anchors the prompt so improvement is real. A sharper, metric-backed answer lifts the score from ten to sixteen — plus six points — with side-by-side diffs, radar balance, staggered metric bars, and a live score trend.",
  },
  {
    id: "07_summary",
    kind: "app_summary",
    caption: "Summary: First vs latest score, strongest/weakest skill & one drill",
    vo: "Every session wraps with a recap computed strictly from stored turns: first score, latest score, strongest skill, weakest skill, and one concrete drill to run next — ready to copy or download as plain text.",
  },
  {
    id: "08_arch",
    kind: "slide_arch",
    caption: "7 live-verified Sarvam APIs — all sub-second · 63 unit · 24 E2E tests",
    vo: "Under the hood, seven live Sarvam APIs run server-side — Saaras, Dictate, Prism, 105B, Translate, Bulbul, and Document AI — every single one verified sub-second. Initial JavaScript dropped sixty-eight percent, frames stay smooth at four-X CPU throttle, and sixty-three unit tests plus twenty-four end-to-end tests pass.",
  },
  {
    id: "09_outro",
    kind: "slide_outro",
    caption: "Live now: https://counterpitch.vercel.app",
    vo: "Stop memorizing scripts. Practice the answer before the moment. Try CounterPitch live today at counterpitch dot vercel dot app.",
  },
];

function runCmd(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, { stdio: opts.stdio ?? "pipe", ...opts });
    let out = "";
    let err = "";
    if (child.stdout) child.stdout.on("data", (d) => { out += String(d); });
    if (child.stderr) child.stderr.on("data", (d) => { err += String(d); });
    child.on("close", (code) => {
      if (code === 0) res({ out: out.trim(), err: err.trim() });
      else rej(new Error(`${cmd} failed (${String(code)}): ${err.slice(-500)}`));
    });
  });
}

async function synthesizeChapter(ch) {
  const mp3Path = join(BUILD_DIR, `${ch.id}.mp3`);
  const res = await fetch(`${BASE_API}/text-to-speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-subscription-key": API_KEY },
    body: JSON.stringify({
      text: ch.vo,
      language_code: "en-IN",
      speaker: "shubh",
      model: process.env.SARVAM_TTS_MODEL || "bulbul:v3",
      pace: 1.0,
      speech_sample_rate: 22050,
      enable_preprocessing: true,
      output_audio_codec: "mp3",
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Bulbul TTS failed for ${ch.id}: HTTP ${String(res.status)}`);
  }
  const data = await res.json();
  const b64 = Array.isArray(data?.audios) ? data.audios.join("") : "";
  if (!b64) throw new Error(`Bulbul TTS returned empty audio for ${ch.id}`);
  writeFileSync(mp3Path, Buffer.from(b64, "base64"));
  const { out } = await runCmd("ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", mp3Path,
  ]);
  const dur = Number.parseFloat(out);
  console.log(`VO ${ch.id}: ${dur.toFixed(2)}s (${String(Buffer.from(b64, "base64").length)} bytes)`);
  return { mp3Path, audioDur: dur };
}

function slideHtml(kind, caption) {
  const commonCss = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${W}px; height: ${H}px; overflow: hidden; font-family: "Onest", "Segoe UI", system-ui, sans-serif; background: #0b1c3c; color: #ffffff; }
    .stage {
      position: relative; width: 100%; height: 100%;
      background: radial-gradient(circle at 75% 30%, rgba(87,144,230,0.30) 0%, rgba(15,47,99,0.92) 45%, #071329 100%);
      padding: 64px 76px; display: flex; flex-direction: column; justify-content: center;
      overflow: hidden;
    }
    .grid-bg {
      position: absolute; inset: 0;
      background-image: radial-gradient(rgba(169,203,255,0.16) 1px, transparent 1px);
      background-size: 32px 32px;
      animation: drift 16s ease-in-out infinite alternate;
      opacity: 0.65;
    }
    @keyframes drift { from { transform: translate(0,0); } to { transform: translate(-18px, -12px); } }
    .orb {
      position: absolute; right: 78px; top: 50%; width: 290px; height: 290px;
      margin-top: -145px; border-radius: 50%;
      background: radial-gradient(circle at 32% 28%, #b9d6ff 0%, #5790e6 32%, #2563c9 66%, #0f2f63 100%);
      box-shadow: 0 30px 90px rgba(37,99,201,0.55), inset 0 0 42px rgba(255,255,255,0.35);
      animation: breathe 4s ease-in-out infinite alternate;
    }
    @keyframes breathe { from { transform: scale(0.95) translateY(6px); } to { transform: scale(1.04) translateY(-6px); } }
    .content { position: relative; z-index: 2; max-width: 780px; }
    .eyebrow {
      display: inline-flex; align-items: center; gap: 10px;
      font-size: 14px; letter-spacing: 0.14em; text-transform: uppercase;
      color: #9ec0f5; font-weight: 500; margin-bottom: 20px;
      animation: up 0.6s cubic-bezier(0.16,1,0.3,1) both;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #5790e6; box-shadow: 0 0 12px #5790e6; }
    h1 {
      font-size: 64px; font-weight: 500; line-height: 1.05; letter-spacing: -0.03em;
      animation: up 0.8s cubic-bezier(0.16,1,0.3,1) 0.12s both;
    }
    h1 em { font-style: normal; color: #7db0ff; }
    p.sub {
      margin-top: 22px; font-size: 22px; line-height: 1.5; color: #c8d6f0; max-width: 640px;
      animation: up 0.8s cubic-bezier(0.16,1,0.3,1) 0.25s both;
    }
    .badge-row { display: flex; gap: 12px; margin-top: 30px; flex-wrap: wrap; animation: up 0.8s cubic-bezier(0.16,1,0.3,1) 0.38s both; }
    .pill { padding: 10px 18px; border-radius: 999px; background: rgba(255,255,255,0.10); border: 1px solid rgba(255,255,255,0.22); font-size: 15px; color: #e8f0ff; }
    .pill--mint { background: rgba(44,211,177,0.16); border-color: rgba(44,211,177,0.45); color: #8af5df; }
    .cards3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 34px; max-width: 1120px; }
    .card {
      background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.16);
      border-radius: 24px; padding: 26px 24px;
      animation: up 0.7s cubic-bezier(0.16,1,0.3,1) both;
    }
    .card:nth-child(1) { animation-delay: 0.2s; }
    .card:nth-child(2) { animation-delay: 0.45s; }
    .card:nth-child(3) { animation-delay: 0.7s; }
    .card-num { font-size: 15px; color: #7db0ff; font-weight: 500; margin-bottom: 10px; }
    .card h3 { font-size: 24px; font-weight: 500; margin-bottom: 8px; }
    .card p { font-size: 16px; color: #c8d6f0; line-height: 1.48; }
    .api-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 26px; max-width: 1128px; }
    .api-card {
      background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18);
      border-radius: 18px; padding: 16px 18px;
      animation: up 0.55s cubic-bezier(0.16,1,0.3,1) both;
    }
    .api-card:nth-child(1){animation-delay:0.1s} .api-card:nth-child(2){animation-delay:0.2s}
    .api-card:nth-child(3){animation-delay:0.3s} .api-card:nth-child(4){animation-delay:0.4s}
    .api-card:nth-child(5){animation-delay:0.5s} .api-card:nth-child(6){animation-delay:0.6s}
    .api-card:nth-child(7){animation-delay:0.7s} .api-card:nth-child(8){animation-delay:0.8s}
    .api-name { font-size: 17px; font-weight: 500; }
    .api-meta { font-size: 13px; color: #9ec0f5; margin-top: 3px; font-family: ui-monospace, monospace; }
    .api-ms { display: inline-block; margin-top: 8px; padding: 3px 10px; border-radius: 999px; background: rgba(44,211,177,0.18); color: #8af5df; font-size: 13px; font-weight: 500; }
    .stats-strip { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 20px; max-width: 1128px; animation: up 0.7s cubic-bezier(0.16,1,0.3,1) 0.9s both; }
    .stat-box { background: rgba(37,99,201,0.28); border: 1px solid rgba(125,176,255,0.35); border-radius: 16px; padding: 14px 18px; }
    .stat-big { font-size: 28px; font-weight: 500; color: #ffffff; }
    .stat-lbl { font-size: 13px; color: #c8d6f0; margin-top: 2px; }
    .caption-bar {
      position: fixed; left: 48px; right: 48px; bottom: 26px; z-index: 20;
      display: flex; justify-content: center; pointer-events: none;
    }
    .caption-pill {
      padding: 9px 20px; border-radius: 999px;
      background: rgba(7,19,41,0.82); border: 1px solid rgba(255,255,255,0.20);
      font-size: 15px; color: #eef4ff; backdrop-filter: blur(8px);
      animation: up 0.5s cubic-bezier(0.16,1,0.3,1) 0.3s both;
    }
    @keyframes up { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
    .brand-lock { display: flex; align-items: center; gap: 14px; margin-bottom: 24px; animation: up 0.6s cubic-bezier(0.16,1,0.3,1) both; }
    .brand-dot { width: 42px; height: 42px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #b9d6ff, #2563c9); box-shadow: 0 0 0 8px rgba(87,144,230,0.22); }
    .brand-txt { font-size: 28px; font-weight: 500; letter-spacing: -0.02em; }
  `;

  if (kind === "slide_intro") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>${commonCss}</style></head><body>
      <div class="stage"><div class="grid-bg"></div><div class="orb"></div>
        <div class="content">
          <div class="brand-lock"><span class="brand-dot"></span><span class="brand-txt">CounterPitch</span></div>
          <div class="eyebrow"><span class="dot"></span>Sarvam AI Hackathon · Learn a New Skill</div>
          <h1>Practice the answer <em>before</em> the moment.</h1>
          <p class="sub">Real-time voice sparring for interviews, salary negotiations, and client pitches — powered by 7 live Sarvam AI APIs.</p>
          <div class="badge-row">
            <span class="pill">3 Opponents</span>
            <span class="pill">10 Indian languages + English</span>
            <span class="pill pill--mint">Live on counterpitch.vercel.app</span>
          </div>
        </div>
      </div>
      <div class="caption-bar"><span class="caption-pill">${caption}</span></div>
    </body></html>`;
  }

  if (kind === "slide_problem") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>${commonCss}</style></head><body>
      <div class="stage"><div class="grid-bg"></div>
        <div class="content" style="max-width:1120px">
          <div class="eyebrow"><span class="dot"></span>The Problem</div>
          <h1 style="font-size:52px">Scripts don't teach you to handle <em>push-back</em>.</h1>
          <div class="cards3">
            <div class="card"><div class="card-num">01</div><h3>Rambling answers</h3><p>Under pressure, candidates bury the headline and lose the listener before the proof lands.</p></div>
            <div class="card"><div class="card-num">02</div><h3>Dodging the prompt</h3><p>Most practice tools praise polite words even when you never answered the actual question.</p></div>
            <div class="card"><div class="card-num">03</div><h3>English-only drills</h3><p>Millions think and speak across Indian languages — prep shouldn't force English only.</p></div>
          </div>
          <div class="badge-row" style="margin-top:26px">
            <span class="pill">Job candidates</span>
            <span class="pill">Salary negotiators</span>
            <span class="pill">Founders &amp; sales teams</span>
          </div>
        </div>
      </div>
      <div class="caption-bar"><span class="caption-pill">${caption}</span></div>
    </body></html>`;
  }

  if (kind === "slide_arch") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>${commonCss}</style></head><body>
      <div class="stage"><div class="grid-bg"></div>
        <div class="content" style="max-width:1128px">
          <div class="eyebrow"><span class="dot"></span>Architecture &amp; Live Verified Latencies</div>
          <h1 style="font-size:46px">7 live Sarvam APIs. Every call <em>sub-second</em>.</h1>
          <div class="api-grid">
            <div class="api-card"><div class="api-name">Saaras v4</div><div class="api-meta">POST /speech-to-text</div><span class="api-ms">257 ms live</span></div>
            <div class="api-card"><div class="api-name">Dictate v2</div><div class="api-meta">POST /v2/dictate</div><span class="api-ms">357 ms live</span></div>
            <div class="api-card"><div class="api-name">Sarvam Prism</div><div class="api-meta">POST /v2/systemone</div><span class="api-ms">437 ms live</span></div>
            <div class="api-card"><div class="api-name">Sarvam 105B</div><div class="api-meta">POST /v2/chat/completions</div><span class="api-ms">628 ms live</span></div>
            <div class="api-card"><div class="api-name">Mayura Translate</div><div class="api-meta">POST /translate</div><span class="api-ms">647 ms live</span></div>
            <div class="api-card"><div class="api-name">Bulbul v3</div><div class="api-meta">POST /text-to-speech</div><span class="api-ms">757 ms live</span></div>
            <div class="api-card"><div class="api-name">Document AI</div><div class="api-meta">POST /doc-ai/v1/job/parse</div><span class="api-ms">214 ms live</span></div>
            <div class="api-card"><div class="api-name">Supabase + Vercel</div><div class="api-meta">bom1 + ap-south-1</div><span class="api-ms">Atomic locks</span></div>
          </div>
          <div class="stats-strip">
            <div class="stat-box"><div class="stat-big">−68.5%</div><div class="stat-lbl">Initial JS (390 kB)</div></div>
            <div class="stat-box"><div class="stat-big">0 drops</div><div class="stat-lbl">At 4× CPU throttle</div></div>
            <div class="stat-box"><div class="stat-big">63 / 63</div><div class="stat-lbl">Vitest unit tests</div></div>
            <div class="stat-box"><div class="stat-big">24 / 24</div><div class="stat-lbl">Playwright E2E tests</div></div>
          </div>
        </div>
      </div>
      <div class="caption-bar"><span class="caption-pill">${caption}</span></div>
    </body></html>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8"><style>${commonCss}</style></head><body>
    <div class="stage"><div class="grid-bg"></div><div class="orb"></div>
      <div class="content">
        <div class="brand-lock"><span class="brand-dot"></span><span class="brand-txt">CounterPitch</span></div>
        <div class="eyebrow"><span class="dot"></span>Try It Live Today</div>
        <h1 style="font-size:58px">Stop memorizing scripts.<br><em>Spar before it counts.</em></h1>
        <p class="sub">https://counterpitch.vercel.app<br>github.com/MoulendraBalaji/Counterpitch</p>
        <div class="badge-row">
          <span class="pill pill--mint">Live Production App</span>
          <span class="pill">Open Source · MIT</span>
          <span class="pill">Built with Sarvam AI</span>
        </div>
      </div>
    </div>
    <div class="caption-bar"><span class="caption-pill">${caption}</span></div>
  </body></html>`;
}

async function injectCaption(page, text) {
  await page.evaluate((msg) => {
    let el = document.getElementById("demo-caption-overlay");
    if (!el) {
      el = document.createElement("div");
      el.id = "demo-caption-overlay";
      Object.assign(el.style, {
        position: "fixed",
        left: "48px",
        right: "48px",
        bottom: "18px",
        zIndex: "99999",
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      });
      const pill = document.createElement("span");
      pill.id = "demo-caption-pill";
      Object.assign(pill.style, {
        padding: "8px 18px",
        borderRadius: "999px",
        background: "rgba(15, 47, 99, 0.90)",
        border: "1px solid rgba(255,255,255,0.22)",
        color: "#ffffff",
        fontFamily: "Onest, system-ui, sans-serif",
        fontSize: "14px",
        fontWeight: "500",
        boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
      });
      el.appendChild(pill);
      document.body.appendChild(el);
    }
    const pill = document.getElementById("demo-caption-pill");
    if (pill) pill.textContent = msg;
  }, text);
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function installAppMocks(page) {
  await page.route("**/api/health", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        mode: "live",
        configured: true,
        sarvam: {
          chatModel: "sarvam-105b-conversations",
          chatEndpoint: "/v2/chat/completions",
          sttModel: "saaras:v4",
          ttsModel: "bulbul:v3",
          tokenFactory: true,
          prism: true,
          dictate: true,
          translate: true,
          documentAi: true,
          contentStudio: true,
          voiceAgentsConfigured: false,
        },
      }),
    }),
  );
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ requestId: "demo-sess", sessionId: "demo-s1", createdAt: Date.now() }),
    }),
  );
  await page.route("**/api/start", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        requestId: "demo-start",
        scenario: "interview",
        difficulty: "standard",
        languageCode: "en-IN",
        question: "Walk me through a hard technical trade-off you made under a tight deadline.",
        source: "picked",
        audioBase64: null,
        audioMime: null,
        audioWarning: null,
      }),
    }),
  );
  await page.route("**/api/hint", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        requestId: "demo-hint",
        tip: "पहले एक ठोस संख्या बताएं, फिर अपने trade-off का कारण समझाइए।",
        languageCode: "hi-IN",
        translated: true,
        audioBase64: null,
        audioMime: null,
        audioWarning: null,
      }),
    }),
  );

  let turnIdx = 0;
  await page.route("**/api/turn", async (route) => {
    turnIdx += 1;
    const isRetry = turnIdx >= 2;
    const body = isRetry
      ? {
          requestId: "demo-turn-2",
          question: "Walk me through a hard technical trade-off you made under a tight deadline.",
          nextQuestion: "Walk me through a hard technical trade-off you made under a tight deadline.",
          isRetry: true,
          prism: { answered: true, answeredProb: 0.91, clarityScore: 4.3, directnessScore: 4.1 },
          transcript: "We cut API p99 latency from 420ms to 180ms by shipping read-through caching and deferring analytics exports for one sprint.",
          rebuttal: "Much sharper — clear metric and explicit scope cut. How did you verify stale cache reads never broke checkout totals?",
          coaching: "Strong outcome first. Next, mention the rollback guard or alert threshold you set.",
          score: { clarity: 4, evidence: 4, empathy: 4, brevity: 4, total: 16, note: "Quantified impact and clear trade-off." },
          audioBase64: null,
          audioMime: null,
          audioWarning: null,
        }
      : {
          requestId: "demo-turn-1",
          question: "Walk me through a hard technical trade-off you made under a tight deadline.",
          nextQuestion: "Walk me through a hard technical trade-off you made under a tight deadline.",
          isRetry: false,
          prism: { answered: false, answeredProb: 0.24, clarityScore: 2.2, directnessScore: 1.8 },
          transcript: "I work really hard with my team and always try to deliver clean scalable code on time.",
          rebuttal: "That sounds nice, but you didn't name a trade-off or a deadline. Which feature did you cut or delay to ship?",
          coaching: "Skip generic traits. Name the exact constraint, what you cut, and the measurable result.",
          score: {
            clarity: 3,
            evidence: 2,
            empathy: 3,
            brevity: 2,
            total: 10,
            note: "Capped at 10/20: answer did not directly address the question.",
          },
          audioBase64: null,
          audioMime: null,
          audioWarning: null,
        };

    const sse = [
      "event: stage",
      `data: ${JSON.stringify({ stage: "you_answer" })}`,
      "",
      "event: stage",
      `data: ${JSON.stringify({ stage: "judged" })}`,
      "",
      "event: stage",
      `data: ${JSON.stringify({ stage: "push_back" })}`,
      "",
      "event: result",
      `data: ${JSON.stringify(body)}`,
      "",
    ].join("\n");

    await sleep(isRetry ? 900 : 1200);
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream; charset=utf-8",
      body: sse,
    });
  });
}

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error("Preview server timed out");
}

async function recordClip(browser, ch, targetDur, fn) {
  const clipDir = join(BUILD_DIR, `raw_${ch.id}`);
  mkdirSync(clipDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    recordVideo: { dir: clipDir, size: { width: W, height: H } },
    reducedMotion: "no-preference",
  });
  await ctx.addInitScript(() => {
    window.localStorage.setItem("cp-guided-done", "1");
    window.localStorage.setItem("cp-theme", "light");
    window.sessionStorage.setItem("cp-intro-done", "1");
  });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const contentStart = await fn(page, t0, targetDur);
  const elapsed = (Date.now() - t0) / 1000;
  const remaining = Math.max(0, targetDur + contentStart - elapsed);
  if (remaining > 0) await sleep(remaining * 1000);
  await ctx.close();

  const file = readdirSync(clipDir).find((f) => f.endsWith(".webm"));
  if (!file) throw new Error(`Missing webm for ${ch.id}`);
  const outMp4 = join(BUILD_DIR, `clip_${ch.id}.mp4`);
  await runCmd("ffmpeg", [
    "-y",
    "-ss", contentStart.toFixed(2),
    "-i", join(clipDir, file),
    "-t", targetDur.toFixed(2),
    "-vf", `scale=${String(W)}:${String(H)}:flags=lanczos,fps=30,format=yuv420p`,
    "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-an",
    outMp4,
  ]);
  return outMp4;
}

const server = spawn(process.execPath, ["./node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
  cwd: ROOT,
  stdio: "ignore",
});

try {
  // 1. Generate all 9 voiceovers with real Sarvam Bulbul v3 TTS.
  const audioMeta = [];
  for (const ch of CHAPTERS) {
    audioMeta.push(await synthesizeChapter(ch));
  }

  // 2. Start preview server & record all 9 chapters tightly synced to voiceover durations.
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({ headless: true });

  const clips = [];
  for (let i = 0; i < CHAPTERS.length; i++) {
    const ch = CHAPTERS[i];
    const targetDur = audioMeta[i].audioDur + 0.75; // breathing room + cross-fade pad
    console.log(`Recording ${ch.id} (${targetDur.toFixed(2)}s)...`);

    const mp4 = await recordClip(browser, ch, targetDur, async (page, t0) => {
      if (ch.kind.startsWith("slide_")) {
        await page.setContent(slideHtml(ch.kind, ch.caption), { waitUntil: "load" });
        await page.evaluate(async () => { await document.fonts.ready; });
        return (Date.now() - t0) / 1000;
      }

      await installAppMocks(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.evaluate(async () => { await document.fonts.ready; });

      if (ch.kind === "app_landing") {
        const start = (Date.now() - t0) / 1000;
        await injectCaption(page, ch.caption);
        await sleep(1600);
        await page.locator("#pick-opponent").scrollIntoViewIfNeeded();
        await sleep(1400);
        await page.getByRole("button", { name: /The Wall, Salary/i }).click();
        await sleep(1200);
        await page.getByRole("button", { name: /The Sceptic, Client/i }).click();
        await sleep(1200);
        await page.getByRole("button", { name: /The Grill, Tech/i }).click();
        await sleep(900);
        await page.getByRole("button", { name: /Hindi \(हिन्दी\)/i }).click();
        await sleep(1100);
        await page.getByRole("button", { name: /Tamil \(தமிழ்\)/i }).click();
        await sleep(1100);
        await page.getByRole("button", { name: /English/i }).click();
        return start;
      }

      // Enter practice workspace before recording starts for chapters 4–7.
      await page.getByRole("button", { name: /Start sparring/i }).click();
      await page.getByTestId("current-question").waitFor({ state: "visible" });
      await sleep(350);

      if (ch.kind === "app_settings") {
        const start = (Date.now() - t0) / 1000;
        await injectCaption(page, ch.caption);
        await sleep(1500);
        await page.getByRole("button", { name: /Round settings/i }).click();
        await sleep(1800);
        await page.getByRole("button", { name: "Dictate", exact: true }).click();
        await sleep(1200);
        await page.locator("#bulbul-speaker").selectOption("priya");
        await sleep(1100);
        await page.getByRole("button", { name: "1.1×", exact: true }).click();
        await sleep(1000);
        await page.getByRole("button", { name: /Round settings/i }).click();
        await sleep(800);
        await page.getByRole("button", { name: "Hint in my language" }).click();
        await sleep(1800);
        return start;
      }

      if (ch.kind === "app_turn_dodge") {
        const start = (Date.now() - t0) / 1000;
        await injectCaption(page, ch.caption);
        const box = page.getByRole("textbox", { name: "Your answer" });
        await box.click();
        await box.pressSequentially("I work really hard with my team and always try to deliver clean scalable code on time.", { delay: 18 });
        await sleep(500);
        await page.getByRole("button", { name: /Spar with me/i }).click();
        await page.locator("[data-round='1']").waitFor({ state: "visible", timeout: 10_000 });
        await sleep(2500);
        await page.locator(".fix-next-card").scrollIntoViewIfNeeded();
        await sleep(1800);
        return start;
      }

      if (ch.kind === "app_retry_compare") {
        // Set up Turn 1 silently before starting clip.
        await page.getByRole("textbox", { name: "Your answer" }).fill("I work really hard with my team and always try to deliver clean scalable code on time.");
        await page.getByRole("button", { name: /Spar with me/i }).click();
        await page.locator("[data-round='1']").waitFor({ state: "visible", timeout: 10_000 });
        await sleep(300);

        const start = (Date.now() - t0) / 1000;
        await injectCaption(page, ch.caption);
        await sleep(900);
        await page.getByRole("button", { name: "Retry this question" }).click();
        await sleep(700);
        const box = page.getByRole("textbox", { name: "Your answer" });
        await box.pressSequentially("We cut API p99 latency from 420ms to 180ms by shipping read-through caching and deferring analytics exports.", { delay: 16 });
        await sleep(400);
        await page.getByRole("button", { name: /Spar with me/i }).click();
        await page.locator("[data-round='2']").waitFor({ state: "visible", timeout: 10_000 });
        await sleep(3200);
        await page.getByRole("tab", { name: "Scores" }).click();
        await sleep(3600);
        return start;
      }

      // app_summary: complete 2 turns before starting clip so summary shows real growth delta!
      await page.getByRole("textbox", { name: "Your answer" }).fill("I work really hard with my team.");
      await page.getByRole("button", { name: /Spar with me/i }).click();
      await page.locator("[data-round='1']").waitFor({ state: "visible", timeout: 10_000 });
      await page.getByRole("button", { name: "Retry this question" }).click();
      await page.getByRole("textbox", { name: "Your answer" }).fill("We cut API p99 latency from 420ms to 180ms by adding caching.");
      await page.getByRole("button", { name: /Spar with me/i }).click();
      await page.locator("[data-round='2']").waitFor({ state: "visible", timeout: 10_000 });
      await sleep(300);

      const start = (Date.now() - t0) / 1000;
      await injectCaption(page, ch.caption);
      await sleep(700);
      await page.getByRole("button", { name: "Open menu" }).click();
      await sleep(500);
      await page.getByRole("menuitem", { name: "Summary", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "visible" });
      await sleep(3500);
      await page.getByRole("dialog").evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await sleep(2500);
      return start;
    });

    clips.push({ mp4, dur: targetDur, audio: audioMeta[i].mp3Path, audioDur: audioMeta[i].audioDur });
  }

  await browser.close();

  // 3. Assemble video with smooth xfade transitions + aligned Bulbul voiceover tracks!
  const ffArgs = ["-y"];
  for (const c of clips) { ffArgs.push("-i", c.mp4); }
  for (const c of clips) { ffArgs.push("-i", c.audio); }

  const vFilters = [];
  let prevLabel = "[0:v]";
  let cumOffset = 0;
  for (let i = 1; i < clips.length; i++) {
    cumOffset += clips[i - 1].dur - XFADE;
    const outLabel = i === clips.length - 1 ? "[vout]" : `[v${String(i)}]`;
    vFilters.push(`${prevLabel}[${String(i)}:v]xfade=transition=fade:duration=${XFADE.toFixed(2)}:offset=${cumOffset.toFixed(2)}${outLabel}`);
    prevLabel = outLabel;
  }

  const aFilters = [];
  let audioStart = 0;
  const mixInputs = [];
  for (let i = 0; i < clips.length; i++) {
    const aIdx = clips.length + i;
    const delayMs = Math.max(0, Math.round((audioStart + 0.15) * 1000));
    const label = `[a${String(i)}]`;
    aFilters.push(`[${String(aIdx)}:a]adelay=${String(delayMs)}|${String(delayMs)},aresample=44100${label}`);
    mixInputs.push(label);
    audioStart += clips[i].dur - (i < clips.length - 1 ? XFADE : 0);
  }
  aFilters.push(`${mixInputs.join("")}amix=inputs=${String(clips.length)}:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`);

  ffArgs.push(
    "-filter_complex", [...vFilters, ...aFilters].join(";"),
    "-map", "[vout]",
    "-map", "[aout]",
    "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-movflags", "+faststart",
    FINAL_MP4,
  );

  console.log("Assembling final MP4 with xfade + Bulbul v3 voiceover...");
  await runCmd("ffmpeg", ffArgs);
  const { out: info } = await runCmd("ffprobe", [
    "-v", "error", "-show_entries", "format=duration,size:stream=codec_name,width,height,sample_rate",
    "-of", "json", FINAL_MP4,
  ]);
  console.log("FINAL_VIDEO_INFO:", info);
} finally {
  server.kill();
  try {
    rmSync(BUILD_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Windows temp handle cleanup
  }
}
