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
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Figtree:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1280px;
      height: 440px;
      overflow: hidden;
      background: #eaf4ff;
      font-family: "Figtree", system-ui, sans-serif;
    }
    .banner {
      position: relative;
      width: 1280px;
      height: 440px;
      background:
        radial-gradient(640px 420px at 78% 48%, rgba(84, 104, 255, 0.14), transparent 72%),
        radial-gradient(420px 300px at 88% 72%, rgba(15, 174, 142, 0.10), transparent 70%),
        linear-gradient(135deg, #f2f8ff 0%, #eaf4ff 55%, #e2eeff 100%);
      border-radius: 28px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 76px;
      border: 1px solid rgba(27, 36, 100, 0.08);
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
      max-width: 650px;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.85);
      border: 1px solid rgba(84, 104, 255, 0.22);
      color: #5468ff;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      box-shadow: 0 6px 20px rgba(27, 36, 100, 0.05);
    }
    .eyebrow-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #e8431f;
      box-shadow: 0 0 0 4px rgba(232, 67, 31, 0.16);
    }
    h1 {
      margin-top: 22px;
      font-family: "Bricolage Grotesque", system-ui, sans-serif;
      font-size: 82px;
      font-weight: 700;
      letter-spacing: -0.04em;
      line-height: 0.98;
      color: #1b2464;
    }
    h1 span {
      color: #5468ff;
    }
    .subtitle {
      margin-top: 16px;
      font-size: 22px;
      font-weight: 500;
      line-height: 1.4;
      color: #4b5492;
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
      background: rgba(255, 255, 255, 0.9);
      border: 1px solid rgba(27, 36, 100, 0.12);
      color: #1b2464;
      font-size: 14px;
      font-weight: 600;
      box-shadow: 0 8px 22px rgba(27, 36, 100, 0.06);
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
      background: rgba(255, 255, 255, 0.94);
      border: 1px solid rgba(15, 174, 142, 0.3);
      border-radius: 16px;
      padding: 11px 16px;
      box-shadow: 0 18px 42px rgba(27, 36, 100, 0.14);
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .score-badge {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: #0fae8e;
      color: #ffffff;
      display: grid;
      place-items: center;
      font-family: "Bricolage Grotesque", sans-serif;
      font-weight: 700;
      font-size: 16px;
    }
    .score-copy small {
      display: block;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #4b5492;
    }
    .score-copy strong {
      font-family: "Bricolage Grotesque", sans-serif;
      font-size: 16px;
      color: #1b2464;
    }
    .lang-float {
      position: absolute;
      left: -12px;
      top: 56px;
      background: rgba(255, 255, 255, 0.94);
      border: 1px solid rgba(84, 104, 255, 0.24);
      border-radius: 999px;
      padding: 8px 15px;
      box-shadow: 0 14px 30px rgba(27, 36, 100, 0.10);
      font-size: 13px;
      font-weight: 700;
      color: #1b2464;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .wave-pill {
      position: absolute;
      left: -26px;
      bottom: 84px;
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid rgba(27, 36, 100, 0.1);
      border-radius: 999px;
      padding: 8px 14px;
      box-shadow: 0 12px 26px rgba(27, 36, 100, 0.09);
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .wave-bar {
      width: 4px;
      border-radius: 999px;
      background: #5468ff;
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
      <p class="subtitle">Voice sparring for interviews, salary talks &amp; pitches — real rebuttals and honest scores in seconds.</p>
      <div class="chips">
        <span class="chip"><span class="chip-dot" style="background:#5468ff"></span>11 Indian Languages</span>
        <span class="chip"><span class="chip-dot" style="background:#0fae8e"></span>Voice Rebuttals</span>
        <span class="chip"><span class="chip-dot" style="background:#e8431f"></span>Live Scoring</span>
      </div>
    </div>

    <div class="right">
      <svg class="orb-svg" viewBox="0 0 380 380" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="orbGrad" cx="34%" cy="30%" r="68%">
            <stop offset="0%" stop-color="#a8b4ff" />
            <stop offset="38%" stop-color="#5468ff" />
            <stop offset="78%" stop-color="#2f3fc9" />
            <stop offset="100%" stop-color="#1b2464" />
          </radialGradient>
          <radialGradient id="mintRim" cx="78%" cy="76%" r="48%">
            <stop offset="0%" stop-color="#0fae8e" stop-opacity="0.72" />
            <stop offset="55%" stop-color="#0fae8e" stop-opacity="0.16" />
            <stop offset="100%" stop-color="#0fae8e" stop-opacity="0" />
          </radialGradient>
          <filter id="orbShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="26" stdDeviation="24" flood-color="#1b2464" flood-opacity="0.22" />
          </filter>
        </defs>

        <!-- Concentric soundwave rings -->
        <circle cx="190" cy="190" r="168" fill="none" stroke="#5468ff" stroke-opacity="0.14" stroke-width="1.8" stroke-dasharray="6 8" />
        <circle cx="190" cy="190" r="142" fill="none" stroke="#0fae8e" stroke-opacity="0.26" stroke-width="2" />
        <circle cx="190" cy="190" r="118" fill="none" stroke="#5468ff" stroke-opacity="0.32" stroke-width="2.2" />

        <!-- Subtle recording indicator dot -->
        <circle cx="305" cy="108" r="13" fill="#e8431f" fill-opacity="0.16" />
        <circle cx="305" cy="108" r="6" fill="#e8431f" />

        <!-- Hero 3D Orb -->
        <g filter="url(#orbShadow)">
          <circle cx="190" cy="190" r="96" fill="url(#orbGrad)" />
          <circle cx="190" cy="190" r="96" fill="url(#mintRim)" />
          <!-- Soft geometric sheen facets -->
          <ellipse cx="155" cy="145" rx="34" ry="20" transform="rotate(-24 155 145)" fill="#ffffff" fill-opacity="0.22" />
          <path d="M108 168 Q190 120 272 168" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1.2" />
          <path d="M110 214 Q190 258 270 214" fill="none" stroke="#0fae8e" stroke-opacity="0.24" stroke-width="1.2" />
          <ellipse cx="190" cy="190" rx="52" ry="95" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.1" />
        </g>
      </svg>

      <div class="lang-float">
        <span style="color:#5468ff">हिन्दी</span>
        <span style="opacity:0.3">·</span>
        <span style="color:#0fae8e">தமிழ்</span>
        <span style="opacity:0.3">·</span>
        <span style="color:#1b2464">తెలుగు</span>
      </div>

      <div class="wave-pill">
        <span class="wave-bar" style="height:10px;opacity:.5"></span>
        <span class="wave-bar" style="height:18px;opacity:.85"></span>
        <span class="wave-bar" style="height:26px;background:#0fae8e"></span>
        <span class="wave-bar" style="height:15px;opacity:.8"></span>
        <span class="wave-bar" style="height:22px"></span>
        <span class="wave-bar" style="height:12px;opacity:.6"></span>
        <span class="wave-bar" style="height:8px;opacity:.4"></span>
      </div>

      <div class="score-float">
        <div class="score-badge">14</div>
        <div class="score-copy">
          <small>Turn Score</small>
          <strong>14 / 20 · Sharp</strong>
        </div>
      </div>
    </div>
  </div>

  <script>
    const canvas = document.getElementById("floor");
    const ctx = canvas.getContext("2d");
    const w = 1280, h = 440, horizon = 178;
    ctx.fillStyle = "#5468ff";
    for (let z = 0; z < 20; z += 1) {
      const p = z / 19;
      const y = horizon + p * p * (h - horizon);
      const scale = 0.25 + p * 1.2;
      const radius = 0.9 + p * 2.1;
      ctx.globalAlpha = 0.045 + p * 0.22;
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
await page.screenshot({ path: OUT_FILE, omitBackground: false });
await browser.close();
console.log("BANNER CREATED:", OUT_FILE);
