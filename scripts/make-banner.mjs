import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const OUT_DIR = resolve(process.cwd(), "assets");
const OUT_FILE = resolve(OUT_DIR, "banner.png");
mkdirSync(OUT_DIR, { recursive: true });

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1280px;
      height: 440px;
      overflow: hidden;
      background: transparent;
      font-family: "Onest", system-ui, sans-serif;
    }
    .banner {
      position: relative;
      width: 1280px;
      height: 440px;
      background:
        radial-gradient(640px 420px at 78% 48%, rgba(87, 144, 230, 0.28), transparent 72%),
        radial-gradient(420px 300px at 88% 78%, rgba(10, 124, 101, 0.22), transparent 70%),
        linear-gradient(135deg, #0b244c 0%, #0f2f63 58%, #153c7c 100%);
      border-radius: 32px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 76px;
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    canvas.floor {
      position: absolute;
      inset: 0;
      width: 1280px;
      height: 440px;
      pointer-events: none;
    }
    .left {
      position: relative;
      z-index: 2;
      max-width: 660px;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #c8d6f0;
      font-size: 12px;
      font-weight: 500;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .eyebrow-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #5790e6;
      box-shadow: 0 0 0 4px rgba(87, 144, 230, 0.22);
    }
    h1 {
      margin-top: 22px;
      font-size: 82px;
      font-weight: 500;
      letter-spacing: -0.04em;
      line-height: 0.98;
      color: #ffffff;
    }
    h1 span {
      color: #5790e6;
    }
    .subtitle {
      margin-top: 16px;
      font-size: 21px;
      font-weight: 400;
      line-height: 1.45;
      color: #c8d6f0;
      max-width: 560px;
    }
    .chips {
      margin-top: 28px;
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: nowrap;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 9px 16px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #ffffff;
      font-size: 14px;
      font-weight: 500;
      white-space: nowrap;
    }
    .chip-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
    .right {
      position: relative;
      z-index: 2;
      width: 380px;
      height: 380px;
      display: grid;
      place-items: center;
      flex: none;
    }
    .orb-svg {
      width: 380px;
      height: 380px;
      overflow: visible;
    }
    .score-float {
      position: absolute;
      right: 0;
      bottom: 48px;
      background: #ffffff;
      border: 1px solid #e6e8ec;
      border-radius: 20px;
      padding: 11px 16px;
      box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .score-badge {
      width: 36px;
      height: 36px;
      border-radius: 999px;
      background: #0a7c65;
      color: #ffffff;
      display: grid;
      place-items: center;
      font-weight: 500;
      font-size: 15px;
    }
    .score-copy small {
      display: block;
      font-size: 10px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #5d6470;
    }
    .score-copy strong {
      font-size: 16px;
      font-weight: 500;
      color: #0a0a0a;
    }
    .lang-float {
      position: absolute;
      left: -14px;
      top: 56px;
      background: rgba(255, 255, 255, 0.96);
      border: 1px solid #e6e8ec;
      border-radius: 999px;
      padding: 8px 15px;
      box-shadow: 0 14px 30px rgba(0, 0, 0, 0.22);
      font-size: 13px;
      font-weight: 500;
      color: #0a0a0a;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .prism-float {
      position: absolute;
      left: -24px;
      bottom: 84px;
      background: #0a7c65;
      color: #ffffff;
      border-radius: 999px;
      padding: 8px 15px;
      box-shadow: 0 12px 26px rgba(0, 0, 0, 0.24);
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <div class="banner">
    <canvas class="floor" id="floor" width="1280" height="440"></canvas>

    <div class="left">
      <div class="eyebrow">
        <span class="eyebrow-dot"></span>
        Sarvam AI Hackathon · Learn a New Skill
      </div>
      <h1>Counter<span>Pitch</span></h1>
      <p class="subtitle">Voice sparring for interviews, salary talks &amp; pitches — real rebuttals, Prism checks, translated hints, and honest scores.</p>
      <div class="chips">
        <span class="chip"><span class="chip-dot" style="background:#5790e6"></span>11 Indian Languages</span>
        <span class="chip"><span class="chip-dot" style="background:#2cd3b1"></span>Sarvam Prism &amp; Translate</span>
        <span class="chip"><span class="chip-dot" style="background:#ff7456"></span>Voice Rebuttals</span>
      </div>
    </div>

    <div class="right">
      <svg class="orb-svg" viewBox="0 0 380 380" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="orbGrad" cx="34%" cy="30%" r="68%">
            <stop offset="0%" stop-color="#c3dcff" />
            <stop offset="36%" stop-color="#5790e6" />
            <stop offset="74%" stop-color="#2563c9" />
            <stop offset="100%" stop-color="#0f2f63" />
          </radialGradient>
          <radialGradient id="mintRim" cx="78%" cy="76%" r="48%">
            <stop offset="0%" stop-color="#2cd3b1" stop-opacity="0.58" />
            <stop offset="55%" stop-color="#2cd3b1" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#2cd3b1" stop-opacity="0" />
          </radialGradient>
          <filter id="orbShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="26" stdDeviation="24" flood-color="#040d1f" flood-opacity="0.45" />
          </filter>
        </defs>

        <circle cx="190" cy="190" r="168" fill="none" stroke="#5790e6" stroke-opacity="0.20" stroke-width="1.6" stroke-dasharray="6 8" />
        <circle cx="190" cy="190" r="142" fill="none" stroke="#2cd3b1" stroke-opacity="0.28" stroke-width="1.8" />
        <circle cx="190" cy="190" r="118" fill="none" stroke="#5790e6" stroke-opacity="0.34" stroke-width="2" />

        <circle cx="305" cy="108" r="13" fill="#ff7456" fill-opacity="0.22" />
        <circle cx="305" cy="108" r="6" fill="#ff7456" />

        <g filter="url(#orbShadow)">
          <circle cx="190" cy="190" r="96" fill="url(#orbGrad)" />
          <circle cx="190" cy="190" r="96" fill="url(#mintRim)" />
          <ellipse cx="155" cy="145" rx="34" ry="20" transform="rotate(-24 155 145)" fill="#ffffff" fill-opacity="0.28" />
          <ellipse cx="190" cy="190" rx="52" ry="95" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1.1" />
        </g>
      </svg>

      <div class="lang-float">
        <span style="color:#2563c9">हिन्दी</span>
        <span style="opacity:0.3">·</span>
        <span style="color:#0a7c65">தமிழ்</span>
        <span style="opacity:0.3">·</span>
        <span style="color:#0f2f63">മലയാളം</span>
      </div>

      <div class="prism-float">Answered: yes</div>

      <div class="score-float">
        <div class="score-badge">16</div>
        <div class="score-copy">
          <small>Turn Score</small>
          <strong>16 / 20 · Sharp</strong>
        </div>
      </div>
    </div>
  </div>

  <script>
    const canvas = document.getElementById("floor");
    const ctx = canvas.getContext("2d");
    const w = 1280, h = 440, horizon = 178;
    ctx.fillStyle = "#5790e6";
    for (let z = 0; z < 20; z += 1) {
      const p = z / 19;
      const y = horizon + p * p * (h - horizon);
      const scale = 0.25 + p * 1.2;
      const radius = 0.9 + p * 2.1;
      ctx.globalAlpha = 0.04 + p * 0.16;
      ctx.beginPath();
      for (let i = -24; i <= 24; i += 1) {
        const x = w * 0.52 + (i / 24) * w * 0.85 * scale;
        if (x < -10 || x > w + 10) continue;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  </script>
</body>
</html>`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 440 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();
await page.setContent(html, { waitUntil: "networkidle" });
await page.evaluate(async () => { await document.fonts.ready; });
await page.waitForTimeout(250);
await page.screenshot({ path: OUT_FILE, omitBackground: true });
await browser.close();
console.log("BANNER CREATED:", OUT_FILE);
