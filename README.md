# CounterPitch

**Voice sparring for interviews, salary negotiations, and client pitches — powered by Sarvam AI.**

> **Hackathon Track:** Sarvam AI Hackathon — _Learn a New Skill_  
> **Live Production App:** https://counterpitch.vercel.app  
> **Demo Video (15 s):** [demo/counterpitch-demo.mp4](demo/counterpitch-demo.mp4)  
> **Component Preview:** https://counterpitch.vercel.app/components _(13 reusable primitives × 8 states)_

---

## Why CounterPitch?

Reading interview advice doesn't prepare you for someone pushing back in real time. CounterPitch gives you a sharp, voice-first counterpart in **11 Indian languages** that:

1. Listens to your spoken answer (or typed draft) with a 28-second countdown clip.
2. Challenges you with a realistic, persona-specific rebuttal (**The Grill** for tech interviews, **The Wall** for salary talks, **The Sceptic** for client pitches).
3. Scores every turn honestly across **Clarity, Evidence, Empathy, and Brevity** (`0–5` each, total `/20`), recomputed server-side — never invented.
4. Speaks the rebuttal back to you in natural Indian-accented audio and tracks your progress across turns with word-level diffs, radar charts, and a session recap modal.

<p align="center">
  <img src="assets/banner.png" alt="CounterPitch — voice sparring powered by Sarvam AI" width="100%" />
</p>

---

## Sarvam AI Integration

All Sarvam calls go through **one server-side client** ([`api/_lib/sarvam.ts`](api/_lib/sarvam.ts)) authenticated with the `api-subscription-key` header. The key never enters the browser bundle (`VITE_` prefix forbidden).

| Capability                    | Sarvam Endpoint             | Model                       | Key Details                                                                                                                                                                                         |
| ----------------------------- | --------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Speech-to-Text (STT)**      | `POST /speech-to-text`      | `saaras:v4`                 | Multipart upload, `mode=transcribe`, clips up to 28 s, normalizes browser codecs (`audio/webm;codecs=opus`, `audio/x-m4a`, `audio/x-wav`, `audio/mpeg`, etc.)                                       |
| **Sparring & Scoring (Chat)** | `POST /v1/chat/completions` | `sarvam-105b-conversations` | Low-latency dialogue model (`reasoning_effort: null` also sent so `sarvam-105b` never burns `max_tokens` on thinking tokens). Strict JSON output validated with Zod; `total` recomputed server-side |
| **Spoken Rebuttal (TTS)**     | `POST /text-to-speech`      | `bulbul:v3`                 | Speaker `shubh` (or `shubh_enhi_ads` for `v4`), `output_audio_codec=mp3` to stay lean inside serverless limits; graceful `audioWarning` fallback if TTS fails so scored text is never lost          |

### Supported Indian Languages (11)

`en-IN` English · `hi-IN` हिन्दी · `bn-IN` বাংলা · `kn-IN` ಕನ್ನಡ · `ml-IN` മലയാളം · `mr-IN` मराठी · `od-IN` ଓଡ଼ିଆ · `pa-IN` ਪੰਜਾਬੀ · `ta-IN` தமிழ் · `te-IN` తెలుగు · `gu-IN` ગુજરાતી

### Resilience & Cost Protection

- **Timeouts:** `30 s` STT, `25 s` Chat/TTS, `10 s` DB calls.
- **Retries:** at most 2 retries with exponential backoff + jitter on `429` and `503` (honors `Retry-After`). **Zero retries** on `402` (quota exhausted).
- **Circuit breaker:** per-API (`stt`, `tts`, `chat`) opens after 4 failures for 30 s with half-open recovery.
- **Spend & rate guards (Supabase Postgres):** per-IP, per-session, global daily cap, `KILL_SWITCH=1`, and per-Sarvam-API shared buckets enforced atomically via `cp_check_rate_limit` **before** every paid call.
- **Mock mode:** `SARVAM_MOCK=1` provides deterministic responses for unit tests and offline local dev without spending credits.

---

## Architecture

```mermaid
flowchart LR
  U["Browser (React 19 + Vite + R3F)"] -->|"POST /api/session, /api/transcribe, /api/turn"| V["Vercel Functions (bom1 Mumbai)"]
  V -->|"HMAC cookie + Origin + Zod + Rate limit"| G["Shared wrapper (api/_lib/http.ts)"]
  G -->|"Atomic RPC & 1h sessions (RLS locked)"| S["Supabase Postgres (ap-south-1 Mumbai)"]
  G -->|"api-subscription-key (server-only)"| A["Sarvam AI (saaras:v4, sarvam-105b-conversations, bulbul:v3)"]
```

### Live Performance Benchmark (`https://counterpitch.vercel.app`)

After colocating Vercel functions to **`bom1` (Mumbai)** next to Supabase **`ap-south-1`**, switching the default chat model to `sarvam-105b-conversations`, removing redundant health round-trips, batching turn saves into `appendTurns()`, and running DB persistence in parallel with TTS:

| Endpoint                                      | Before (`iad1` + `sarvam-105b`) | After (`bom1` + `sarvam-105b-conversations`) |
| --------------------------------------------- | ------------------------------- | -------------------------------------------- |
| `POST /api/session`                           | —                               | **942 ms** (`201 Created`)                   |
| `POST /api/turn` _(chat + MP3 TTS + DB save)_ | 23,560 ms                       | **4,884 ms** _(4.8× faster)_                 |
| `POST /api/transcribe` _(real MP3 → text)_    | —                               | **1,686 ms** (`200 OK`)                      |

---

## Project Structure

```text
Counterpitch/
├── api/
│   ├── health.ts                 # GET  /api/health (mode, config status)
│   ├── session.ts                # POST /api/session (issues signed HttpOnly cookie)
│   ├── state.ts                  # GET  /api/state (persisted turn count & scores)
│   ├── reset.ts                  # POST /api/reset (deletes DB session & clears cookie)
│   ├── transcribe.ts             # POST /api/transcribe (MIME normalization + Sarvam STT)
│   ├── turn.ts                   # POST /api/turn (chat + parallel DB save & Sarvam TTS)
│   └── _lib/
│       ├── crypto.ts             # HMAC-SHA256 signing & timing-safe compare
│       ├── env.ts                # Zod-validated server env loader
│       ├── errors.ts             # Typed AppError + safe public error mapping
│       ├── http.ts               # One shared wrapper (method, Origin, CT, size, Zod, session, limits, requestId)
│       ├── limits.ts             # Per-IP, per-session, daily cap, kill switch, per-API buckets
│       ├── prompt.ts             # Untrusted-input wrapping, JSON extraction, score clamping
│       ├── request.ts            # Header/body/query readers
│       ├── sarvam.ts             # Single resilient Sarvam client (STT, Chat, TTS)
│       ├── session.ts            # Signed cookies + 1h Supabase sessions (appendTurns)
│       ├── supabase.ts           # Zero-dep PostgREST/RPC client (fail-closed)
│       └── vercel-types.ts       # Minimal typed Vercel handler interfaces
├── supabase/
│   └── migrations/
│       └── 20261226000000_counterpitch_store.sql  # RLS-locked tables + atomic RPC
├── src/
│   ├── App.tsx                   # Guided 3-step run, Entry, and Practice studio phases
│   ├── RouteApp.tsx              # Client router (/, /components, 404) + FloorCanvas + ripples
│   ├── components/
│   │   ├── FloorCanvas.tsx       # Perspective dotted floor reacting to mic & pointer
│   │   ├── OrbCanvas.tsx         # @react-three/fiber reactive 3D orb (DPR cap, pause hidden)
│   │   ├── GuidedRun.tsx         # 3-step onboarding (pick, live mic check, first question)
│   │   ├── OpponentPicker.tsx    # Tilting persona cards + native-script language tiles
│   │   ├── TurnTracker.tsx       # Volley ball waiting tracker (real SSE stages only)
│   │   ├── CountdownRing.tsx     # 28 s SVG countdown ring around round mic button
│   │   ├── WaveformVisualizer.tsx
│   │   ├── RecordingTimerBar.tsx
│   │   ├── InlineErrorBanner.tsx
│   │   ├── LiveTranscriptPreview.tsx
│   │   ├── ScoreRadarChart.tsx
│   │   ├── MetricBarGroup.tsx
│   │   ├── RebuttalAudioPlayer.tsx
│   │   ├── AnswerDiffHighlighter.tsx
│   │   ├── OpponentPersonaBadge.tsx
│   │   ├── SparringTurnTimeline.tsx
│   │   ├── SessionExpiryPill.tsx
│   │   ├── EmptyStatePromptCard.tsx
│   │   ├── SessionSummaryModal.tsx
│   │   ├── ComponentPreview.tsx  # Live showcase at /components
│   │   ├── TopBar.tsx
│   │   ├── NotFound.tsx
│   │   └── ui/                   # 13 reusable state-complete primitives
│   ├── hooks/                    # useRecorder, useTheme, useCountUp, usePressRipple, usePageVisible, useReducedMotion, useOnlineStatus
│   ├── schemas/                  # Shared Zod schemas & 11 supported Indian languages
│   ├── services/api.ts           # Typed frontend client (timeouts, SSE support, Zod validation)
│   └── styles/                   # Design tokens (light/dark), app, UI, features, widgets CSS
├── tests/
│   ├── unit/                     # Vitest (wrapper, session, limits, prompt, Sarvam, routes, TTS fallback)
│   └── e2e/                      # Playwright (smoke, interactions, 13-widget flow, screenshots)
├── scripts/
│   ├── check-env.mjs             # Checks required env names without printing values
│   ├── make-share-image.mjs      # Generates Open Graph share image
│   └── record-demo.mjs           # Records 15 s 1280×720 H.264 demo video
├── demo/counterpitch-demo.mp4    # 15 s hackathon submission demo video
├── screenshots/                  # Verified 360px & 1280px, light & dark captures
├── .github/workflows/ci.yml      # SHA-pinned CI (typecheck, lint, test, build, audit, secret scan)
├── vercel.json                   # bom1 region, Vite preset, SPA rewrites, strict security headers
└── sarvam_quickstart.py          # Standalone Python SDK check (sarvamai)
```

---

## Security & Privacy Model

- **Zero browser secrets:** `SARVAM_API_SUBSCRIPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SESSION_SECRET` exist only server-side.
- **One shared API wrapper** ([`api/_lib/http.ts`](api/_lib/http.ts)) enforces on every route: allowed method (`405`), exact `Origin` check (`403`, allowing `APP_ORIGIN` and this project's own Vercel URLs — never `*`), `Content-Type: application/json` (`415`), body size limit (`413`), Zod validation (`400`), HMAC-signed session (`401`), per-IP/per-session limits (`429` + `Retry-After`), request ID, and safe JSON errors with no stack traces.
- **Tamper-resistant sessions:** random ID stored in an HMAC-SHA256 signed `HttpOnly; Secure; SameSite=Strict` cookie. History and scores live in **Supabase Postgres** (`cp_sessions`, 1 h expiry) — browser-supplied history/scores are ignored.
- **RLS-locked database:** both `cp_sessions` and `cp_rate_limits` have Row Level Security enabled with **no public policies** and all privileges revoked from `public`, `anon`, and `authenticated`. `cp_check_rate_limit` uses `SECURITY INVOKER` and is executable by `service_role` only.
- **Fail closed:** if Supabase is missing or unreachable in live mode, paid calls are refused with `503`.
- **Untrusted text handling:** every input, transcript, and model output is rendered strictly as plain React text (zero `dangerouslySetInnerHTML`), and model prompts wrap user answers in `<user_answer>` tags.
- **HTTP security headers** verified live on `https://counterpitch.vercel.app`: strict `Content-Security-Policy` (`connect-src 'self'`, `frame-ancestors 'none'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy: microphone=(self)`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and `Cache-Control: no-store` on `/api/*`.

---

## Design, Motion & Accessibility

- **Palette:** Background `#eaf4ff` · Ink `#1b2464` · Orb `#5468ff` · Mint `#0fae8e` · Coral `#e8431f` _(recording & alerts only)_ — full dark mode supported.
- **Typography:** _Bricolage Grotesque_ headings + _Figtree_ body.
- **Component library (`/components`):** `Button`, `MicButton`, `ScenarioTabs`, `LanguagePicker`, `ScoreMeter`, `TugBar`, `TranscriptBubble`, `HintDrawer`, `Scorecard`, `Toast`, `Skeleton`, `ConfirmDialog`, `EmptyState` — each in `default`, `hover`, `pressed`, `focus`, `loading`, `disabled`, `success`, `error`.
- **60 fps & Accessibility:** `44 px` minimum touch targets, zero layout shift on loading, visible focus outlines, skip link, `aria-live` status slots, keyboard modal trap/Escape, `360 px` overflow-free responsive layout, DPR capped at `1.5`, hidden/offscreen canvases paused, and motion disabled for `prefers-reduced-motion`.

<p align="center">
  <img src="screenshots/components-1280-dark.png" alt="Component preview matrix in dark mode" width="90%" />
</p>

---

## Testing & CI

Every push and PR runs SHA-pinned GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)):

| Check                                                    | Status                      |
| -------------------------------------------------------- | --------------------------- |
| `npm run typecheck` _(strict TS across app, API, tests)_ | Pass                        |
| `npm run lint` _(`--max-warnings=0`)_                    | Pass (0 errors, 0 warnings) |
| `npm test` _(Vitest, `SARVAM_MOCK=1`)_                   | **34 / 34 pass**            |
| `npm run build` _(Vite production bundle)_               | Pass                        |
| `npm run test:e2e` _(Playwright Chromium)_               | **19 / 19 pass**            |
| `npm audit --audit-level=high`                           | **0 vulnerabilities**       |
| Secret scan                                              | No secrets detected         |

Unit tests explicitly prove rejection of bad input (`400`), oversize body (`413`), wrong `Origin` (`403`), missing/forged session (`401`), exceeded rate limits (`429` + `Retry-After`), browser-injected history/scores, kill switch, Supabase-down fail-closed behavior (`503`), and TTS failure fallback (`audioWarning`).

---

## Local Setup

```bash
npm install
cp .env.example .env   # fill in your values (never commit .env)
npm run check:env      # confirms required env var names only
npm run dev            # Vite frontend on http://localhost:5173
vercel dev             # optional: run /api serverless routes locally
```

### Environment Variables

| Variable                      | Required   | Purpose                                                   |
| ----------------------------- | ---------- | --------------------------------------------------------- |
| `SARVAM_API_SUBSCRIPTION_KEY` | Yes (live) | Server-only Sarvam API key                                |
| `SUPABASE_URL`                | Yes (live) | Supabase project URL                                      |
| `SUPABASE_SERVICE_ROLE_KEY`   | Yes (live) | Server-only `sb_secret_*` or `service_role` key           |
| `SESSION_SECRET`              | Yes (live) | Unique HMAC signing secret (`>= 16` chars)                |
| `APP_ORIGIN`                  | Yes        | Allowed origin(s), e.g. `https://counterpitch.vercel.app` |
| `SARVAM_CHAT_MODEL`           | No         | Default: `sarvam-105b-conversations`                      |
| `SARVAM_STT_MODEL`            | No         | Default: `saaras:v4`                                      |
| `SARVAM_TTS_MODEL`            | No         | Default: `bulbul:v3`                                      |
| `SARVAM_MOCK`                 | No         | Set `1` for local/test mock mode without spending credits |
| `DAILY_GLOBAL_CAP`            | No         | Global daily paid-call cap (default: `500`)               |
| `KILL_SWITCH`                 | No         | Set `1` to pause all paid Sarvam calls immediately        |

Apply the database schema using [`supabase/migrations/20261226000000_counterpitch_store.sql`](supabase/migrations/20261226000000_counterpitch_store.sql).

### Useful Scripts

```bash
npm run typecheck      # strict TS check (app, api, tests)
npm run lint           # ESLint (--max-warnings=0)
npm test               # Vitest unit & handler tests
npm run build          # production build
npm run test:e2e       # Playwright E2E + screenshots
node scripts/record-demo.mjs   # re-record 15 s demo MP4
```

### Tech Stack

Vite 6 · React 19 · TypeScript (strict) · CSS variables · `@react-three/fiber` · Three.js · Zod 4 · Vercel Functions (`bom1`) · Supabase Postgres (`ap-south-1`) · Sarvam AI (`saaras:v4`, `sarvam-105b-conversations`, `bulbul:v3`) · Vitest · Playwright

---

_Built for practice and learning — feedback and scores are coaching aids, not guarantees of outcome._
