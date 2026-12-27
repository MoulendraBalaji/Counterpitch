# CounterPitch

**Voice sparring for interviews, salary negotiations, and client pitches — powered by Sarvam AI.**

> **Hackathon Track:** Sarvam AI Hackathon — _Learn a New Skill_  
> **Live Production App:** https://counterpitch.vercel.app  
> **Demo Video (15 s):** [demo/counterpitch-demo.mp4](demo/counterpitch-demo.mp4)  
> **Component Preview:** https://counterpitch.vercel.app/components _(20 reusable primitives × 8 states)_

---

## Why CounterPitch?

Reading interview advice doesn't prepare you for someone pushing back in real time. CounterPitch gives you a sharp, voice-first counterpart in **11 Indian languages** that:

1. Opens each round with a server-picked or generated **spoken question** (optionally tailored to a pasted job description).
2. Listens to your answer (28-second clip) or typed draft with a live **MicCheck**, waveform, and countdown ring.
3. Evaluates objectively with **Sarvam Prism** (`Answered: yes/no`, clarity, directness) to steer the rebuttal.
4. Challenges you with a persona-specific rebuttal (**The Grill** for tech interviews, **The Wall** for salary talks, **The Sceptic** for client pitches) ending with your next follow-up question, and speaks it back in your chosen language.
5. Tracks every turn with **Clarity, Evidence, Empathy, and Brevity** (`0–5` each, total `/20` recomputed server-side), **Retry this question** before/after deltas, a **ScoreTrend** sparkline, a **5-question goal**, translated spoken hints (**Sarvam Translate + Bulbul**), and plain-text copy/download recaps.

<p align="center">
  <img src="assets/banner.png" alt="CounterPitch — voice sparring powered by Sarvam AI" width="100%" />
</p>

---

## Sarvam AI Integration

All Sarvam calls go through **one server-side client** ([`api/_lib/sarvam.ts`](api/_lib/sarvam.ts)) authenticated with the `api-subscription-key` header. The key never enters the browser bundle (`VITE_` prefix forbidden).

| Capability | Sarvam Endpoint | Model | Key Details |
| --- | --- | --- | --- |
| **Sarvam 105B (Chat & Scoring)** | `POST /v2/chat/completions` | `sarvam-105b-conversations` | Low-latency dialogue model (`reasoning_effort: null` also sent). Language-enforced prompt with code-mixing support, JSON-safe history, single retry on invalid JSON, `<user_answer>` / `<job_description>` escaping, server-clamped scores |
| **Token Factory** | `POST /v2/chat/completions` & `POST /v2/systemone` | `sarvam-105b-conversations` / `sarvam-prism` | Unified `https://api.sarvam.ai/v2` inference layer powering both sparring turns and Prism checks (live-verified `200 OK`) |
| **Sarvam Prism** | `POST /v2/systemone` | `sarvam-prism` | `noul` (`answered`) + 6-level `score` (`clarity`, `directness`) evaluation steering push-back via `<prism_check>`. Fails gracefully to `null` if unavailable so scoring never breaks |
| **Saaras (Speech-to-Text)** | `POST /speech-to-text` | `saaras:v4` | Multipart upload, `mode=transcribe`, magic-byte signature validation (WAV/WebM/OGG/FLAC/MP3/MP4/AAC), clips up to 28 s / 3 MiB |
| **Dictate (Clean Speech)** | `POST /v2/dictate` | Dictate v2 | Optional speech engine toggle inside **Round settings** for filler-free dictation on clips ≤ 30 s, with automatic graceful fallback to Saaras |
| **Bulbul (Spoken Audio TTS)** | `POST /text-to-speech` | `bulbul:v3` | `output_audio_codec=mp3`, **sentence-boundary trimming at 2,500 chars** (REST doc limit — never cuts mid-sentence), graceful `audioWarning` fallback |
| **Content Studio (Voice Controls)** | `POST /text-to-speech` | `bulbul:v3` | Voice & pace studio controls inside **Round settings** (8 verified lowercase speakers: `shubh`, `rahul`, `priya`, `neha`, `kavya`, `aditya`, `rohan`, `simran`; pace `0.9×`–`1.1×`) |
| **Mayura / Sarvam Translate** | `POST /translate` | `mayura:v1` | Translates coaching tips into all 11 Indian languages (`od-IN`, `pa-IN`, `gu-IN`, etc.) with `modern-colloquial` mode (skips network for `en-IN`) |
| **Document AI** | `POST /doc-ai/v1/job/parse` | Document AI v1 | **`Import PDF (Document AI)`** inside **Round settings** (`%PDF-` signature check, max 3 MiB, async job status/result polling) to tailor questions from a PDF job description |
| **Voice Agents** | `apps.sarvam.ai` *(optional)* | Config-gated | Honestly reported in `/api/health` (`voiceAgentsConfigured`) and **Round settings**; activates only when `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, and `SARVAM_AGENT_APP_ID` are set |

### Supported Indian Languages (11)

`en-IN` English · `hi-IN` हिन्दी · `bn-IN` বাংলা · `kn-IN` ಕನ್ನಡ · `ml-IN` മലയാളം · `mr-IN` मराठी · `od-IN` ଓଡ଼ିଆ · `pa-IN` ਪੰਜਾਬੀ · `ta-IN` தமிழ் · `te-IN` తెలుగు · `gu-IN` ગુજરાતી

### Resilience & Cost Protection

- **Overall deadlines:** `maxDuration` set in `vercel.json` (`30 s` on `start`, `turn`, `hint`, `transcribe`; `15 s` on other routes) with shared `deadlineMs` inside `turn.ts`.
- **Retries:** at most 2 retries with exponential backoff + jitter on `429` and `503` (honors `Retry-After`). **Zero retries** on `402`.
- **Circuit breaker:** per-API (`stt`, `dictate`, `tts`, `chat`, `prism`, `translate`, `docai`) opens after 4 failures for 30 s with half-open recovery. HTTP `429` does **not** trip the circuit breaker.
- **Namespaced rate limits & spend guards (Supabase Postgres):** keys namespaced by route & window (`rl:turn:ip:...`, `rl:stt:session:...`, `rl:hint:...`), shared-NAT-friendly per-IP caps with strict per-session limits, Zod validation **before** charging daily cap/buckets, `KILL_SWITCH=1`, and atomic per-session `cp_begin_turn` / `cp_append_turn_atomic` locks with required `Idempotency-Key` on `/api/turn`.
- **Scheduled cleanup:** hourly `pg_cron` job (`cp_cleanup_expired_hourly`) purges expired sessions, rate-limit rows, and idempotency records.
- **Mock mode:** `SARVAM_MOCK=1` provides deterministic responses for unit tests and offline local dev without spending credits.

---

## Architecture

```mermaid
flowchart LR
  U["Browser (React 19 + Vite + R3F)"] -->|"POST /api/session, /start, /transcribe, /hint, /turn"| V["Vercel Functions (bom1 Mumbai)"]
  V -->|"HMAC cookie + Origin + Zod + Namespaced Limits"| G["Shared wrapper (api/_lib/http.ts)"]
  G -->|"Atomic advisory locks & 1h sessions (RLS locked)"| S["Supabase Postgres (ap-south-1 Mumbai)"]
  G -->|"api-subscription-key (server-only)"| A["Sarvam AI (saaras:v4, sarvam-prism, sarvam-105b-conversations, mayura:v1, bulbul:v3)"]
```

### Live Performance Benchmark (`https://counterpitch.vercel.app`)

Measured after colocating Vercel functions to **`bom1` (Mumbai)** next to Supabase **`ap-south-1`** and switching the default chat model to `sarvam-105b-conversations`:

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
│   ├── start.ts                  # POST /api/start (picks/generates opening question + TTS audio)
│   ├── state.ts                  # GET  /api/state (persisted turn count, scores, currentQuestion)
│   ├── reset.ts                  # POST /api/reset (deletes DB session & clears cookie)
│   ├── hint.ts                   # POST /api/hint (Sarvam Translate mayura:v1 + Bulbul TTS)
│   ├── document.ts               # POST /api/document (Document AI async PDF parse + %PDF- check)
│   ├── transcribe.ts             # POST /api/transcribe (Saaras STT + optional Dictate w/ fallback)
│   ├── turn.ts                   # POST /api/turn (Prism + chat + JSON retry + TTS + atomic save)
│   └── _lib/
│       ├── crypto.ts             # HMAC-SHA256 signing & timing-safe compare
│       ├── env.ts                # Zod-validated server env loader
│       ├── errors.ts             # Typed AppError + safe public error mapping
│       ├── http.ts               # Shared wrapper (method, Origin, CT, size, Zod, session, limits)
│       ├── limits.ts             # Namespaced per-IP/session, daily cap, kill switch, API buckets
│       ├── prompt.ts             # Escaped XML tags, languageCode rules, Prism/JD steering, clamping
│       ├── questions.ts          # Curated scenario opening bank, hints, JD question prompt
│       ├── request.ts            # Header/body/query readers
│       ├── sarvam.ts             # Resilient Sarvam client (STT, Prism, Chat, Translate, TTS)
│       ├── session.ts            # Signed cookies + 1h Supabase sessions + idempotent locks
│       ├── supabase.ts           # Zero-dep PostgREST/RPC client (fail-closed, 503 on outage)
│       └── vercel-types.ts       # Minimal typed Vercel handler interfaces
├── supabase/migrations/
│   ├── 20261226000000_counterpitch_store.sql            # RLS-locked tables + atomic rate-limit RPC
│   ├── 20261227000000_turn_idempotency_and_cleanup.sql  # Advisory-locked turns + pg_cron cleanup
│   └── 20261227010000_opening_question.sql              # current_question column + 9-arg RPC
├── src/
│   ├── App.tsx                   # Landing, Guided 3-step run, and compact split Practice studio
│   ├── RouteApp.tsx              # Client router (/, /components, 404) + FloorCanvas + ripples
│   ├── components/
│   │   ├── LandingPage.tsx       # Deep navy hero, focus-trapped menu overlay, true facts, footer
│   │   ├── OrbCanvas.tsx         # Lazy-loaded @react-three/fiber orb behind CSS fallback + boundary
│   │   ├── OrbScene.tsx          # MeshPhysicalMaterial, RoomEnvironment, 4 states, adaptive detail
│   │   ├── QuestionCard.tsx      # Navy stage card: Q#, prompt, orb, replay, hint, new question
│   │   ├── MicCheck.tsx          # Live mic meter + "We can hear you" + skippable check
│   │   ├── RoundProgress.tsx     # 5-question goal tracker that opens summary on completion
│   │   ├── ScoreTrend.tsx        # Compact SVG sparkline of turn totals across session
│   │   ├── RetryCompare.tsx      # Before/after score comparison on retried questions
│   │   ├── ReportActions.tsx     # Copy summary / Download .txt with Toast feedback
│   │   ├── ShortcutsHelp.tsx     # Keyboard shortcuts dialog (R to record, Ctrl+Enter to send)
│   │   ├── GuidedRun.tsx         # 3-step onboarding (pick, MicCheck, first question)
│   │   ├── OpponentPicker.tsx    # Large persona cards + 11 native-script language tiles
│   │   ├── TurnTracker.tsx       # Volley ball waiting tracker (real SSE stages only)
│   │   ├── CountdownRing.tsx     # 28 s SVG countdown ring around round mic button
│   │   ├── WaveformVisualizer.tsx, RecordingTimerBar.tsx, InlineErrorBanner.tsx
│   │   ├── LiveTranscriptPreview.tsx, ScoreRadarChart.tsx, MetricBarGroup.tsx
│   │   ├── RebuttalAudioPlayer.tsx, AnswerDiffHighlighter.tsx, OpponentPersonaBadge.tsx
│   │   ├── SparringTurnTimeline.tsx, SessionExpiryPill.tsx, EmptyStatePromptCard.tsx
│   │   ├── SessionSummaryModal.tsx, TopBar.tsx, NotFound.tsx
│   │   ├── ComponentPreview.tsx  # Live showcase at /components (20 components × 8 states)
│   │   └── ui/                   # Button (with arrow), Eyebrow, StackedLines + 13 core primitives
│   ├── utils/audioEnvelope.ts    # Decodes audio copy into RMS volume envelope (no Web Audio reroute)
│   ├── hooks/                    # useRecorder, useTheme, useCountUp, usePressRipple, etc.
│   ├── schemas/                  # Shared Zod schemas & 11 supported Indian languages
│   ├── services/api.ts           # Typed frontend client (Idempotency-Key, startRound, fetchHint)
│   └── styles/                   # tokens.css (light/dark AA), app, ui, features, widgets, landing
├── tests/
│   ├── unit/                     # Vitest (wrapper, session, limits, prompt, hardening, round-flow, prism-hint, sarvam, routes, tts fallback)
│   └── e2e/                      # Playwright (smoke, interactions, features, theme/11-lang clipping, screenshots)
├── scripts/                      # check-env.mjs, make-banner.mjs, make-share-image.mjs, record-demo.mjs
├── demo/counterpitch-demo.mp4    # 15 s hackathon submission demo video
├── screenshots/                  # Verified 360px & 1280px, light & dark captures
├── .github/workflows/ci.yml      # SHA-pinned CI (typecheck, lint, test, build, audit, secret scan)
└── vercel.json                   # bom1 region, maxDuration, Vite preset, strict security headers
```

---

## Design, Theme & Accessibility

- **Palette (WCAG AA checked):**
  - **Light:** Page `#ffffff` · Surface `#f4f4f4` · Ink `#0a0a0a` (`19.8:1`) · Muted `#5d6470` (`5.96:1`) · Brand `#2563c9` (`5.67:1` w/ white) · Deep Navy stage `#0f2f63` (`13.07:1` w/ white) · Light Blue `#5790e6` · Ghost `#d7dae1` · Hairline `#e6e8ec` · Mint `#0a7c65` (`5.14:1` w/ white) · Coral `#c83214` (`5.35:1` w/ white).
  - **Dark:** Page `#0a0d14` · Surface `#131823` · Ink `#f4f6fa` (`17.96:1`) · Muted `#a0a8b8` (`7.43:1`) · Mint `#2cd3b1` (`9.35:1`) · Coral `#ff7456` (`6.67:1`).
- **Typography:** **Onest 400/500** with system and Indic Noto Sans fallbacks across all 11 languages (no glyph clipping verified in Playwright; root `font-size` stays fixed at `16px`, sized with `clamp()`).
- **Shape & Layout:** `1.5rem` card radius, `2rem` large panels, `999px` pill buttons, `0.75rem` page inset. Above-the-fold practice workspace at both `1366×720` and `390×844`, compact top bar with session menu, collapsible `Round settings` (with optional job description), desktop internally scrolling panels, and fixed safe-area mobile bottom mic bar.
- **3D Orb (`OrbCanvas`):** lazy-loaded Three.js (`OrbScene` chunk `6.73 kB`) using `MeshPhysicalMaterial` (clearcoat + iridescence) lit by local `RoomEnvironment` via `PMREMGenerator`, smooth harmonic displacement, glowing inner core, rim light, and soft contact shadow. Four states: `idle`, `listening` (`--mic-level`), `thinking`, `speaking` (decoded copy envelope). Adaptive geometry detail for phones/software WebGL, DPR capped at `1.5`, paused when hidden/offscreen, still frame under `prefers-reduced-motion`, error boundary + CSS sphere fallback.
- **Component library (`/components`):** 13 core primitives + 7 sparring widgets (**20 components × 8 states**): `Button`, `MicButton`, `ScenarioTabs`, `LanguagePicker`, `ScoreMeter`, `TugBar`, `TranscriptBubble`, `HintDrawer`, `Scorecard`, `Toast`, `Skeleton`, `ConfirmDialog`, `EmptyState`, `QuestionCard`, `MicCheck`, `RoundProgress`, `ScoreTrend`, `RetryCompare`, `ReportActions`, `ShortcutsHelp`.
- **Keyboard & Accessibility:** `R` to record/stop (paused while typing), `Ctrl+Enter` / `Cmd+Enter` to send, `Esc` to close dialogs/menus, focus-trapped full-screen landing menu overlay, `44 px` minimum touch targets, visible focus outlines, skip link, `aria-live` status slots, and `360 px` overflow-free responsive layout.

<p align="center">
  <img src="screenshots/components-1280-dark.png" alt="CounterPitch 20-component preview matrix in dark mode" width="90%" />
</p>

---

## Security & Privacy Model

- **Zero browser secrets:** `SARVAM_API_SUBSCRIPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SESSION_SECRET` exist only server-side.
- **One shared API wrapper** ([`api/_lib/http.ts`](api/_lib/http.ts)) enforces method (`405`), exact `Origin` (`403`, never `*`), `Content-Type: application/json` (`415`), aligned body/audio limits (`413`, `MAX_AUDIO_BYTES=3145728`), Zod validation (`400`, **before** charging spend caps), HMAC-signed session (`401`), store-outage handling (`503`, never `401`), namespaced per-IP/per-session limits (`429` + `Retry-After`), request ID, and safe JSON errors.
- **Tamper-resistant, atomic sessions:** `HttpOnly; Secure; SameSite=Strict` signed cookie; history, scores, and `currentQuestion` live in **Supabase Postgres** (1 h TTL). Concurrent turns serialize under `pg_advisory_xact_lock` with required `Idempotency-Key`.
- **RLS-locked database:** `cp_sessions`, `cp_rate_limits`, and `cp_turn_idempotency` have RLS enabled with **no public policies**, all privileges revoked from `public`/`anon`/`authenticated`, and `SECURITY INVOKER` functions executable by `service_role` only.
- **Untrusted text handling:** rendered strictly as plain React text (zero `dangerouslySetInnerHTML`); prompts escape and wrap `<user_answer>`, `<current_question>`, `<conversation_history>`, and `<job_description>`.
- **Strict CSP & HTTP headers:** verified `Content-Security-Policy` (no CDN scripts, import maps, inline scripts, or remote images), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy: microphone=(self)`, `COOP`, `CORP`, and `Cache-Control: no-store` on `/api/*`.

---

## Testing & CI

| Check                                                    | Status                      |
| -------------------------------------------------------- | --------------------------- |
| `npm run typecheck` _(strict TS across app, API, tests)_ | Pass                        |
| `npm run lint` _(`--max-warnings=0`)_                    | Pass (0 errors, 0 warnings) |
| `npm test` _(Vitest, `SARVAM_MOCK=1`)_                   | **10 files · 55 / 55 pass** |
| `npm run build` _(Vite production bundle)_               | Pass                        |
| `npm run test:e2e` _(Playwright Chromium)_               | **24 / 24 pass**            |
| `npm audit --audit-level=high`                           | **0 vulnerabilities**       |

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
| `SARVAM_CHAT_ENDPOINT`        | No         | Default: `/v2/chat/completions` (Token Factory)           |
| `SARVAM_STT_MODEL`            | No         | Default: `saaras:v4`                                      |
| `SARVAM_TTS_MODEL`            | No         | Default: `bulbul:v3`                                      |
| `SARVAM_MOCK`                 | No         | Set `1` for local/test mock mode without spending credits |
| `RATE_LIMIT_IP_MAX`           | No         | Shared-network per-IP limit (default: `600`)              |
| `RATE_LIMIT_SESSION_MAX`      | No         | Strict per-session limit (default: `30`)                  |
| `SARVAM_BUCKET_PRISM_MAX`     | No         | Per-window Prism cap (default: `20`)                      |
| `SARVAM_BUCKET_TRANSLATE_MAX` | No         | Per-window Translate cap (default: `20`)                  |
| `SARVAM_BUCKET_DICTATE_MAX`   | No         | Per-window Dictate cap (default: `20`)                    |
| `SARVAM_BUCKET_DOCAI_MAX`     | No         | Per-window Document AI cap (default: `10`)                |
| `DAILY_GLOBAL_CAP`            | No         | Global daily paid-call cap (default: `500`)               |
| `KILL_SWITCH`                 | No         | Set `1` to pause all paid Sarvam calls immediately        |
| `SARVAM_ORG_ID`               | Optional   | Enables Voice Agents status when all 3 agent IDs are set  |
| `SARVAM_WORKSPACE_ID`         | Optional   | Enables Voice Agents status when all 3 agent IDs are set  |
| `SARVAM_AGENT_APP_ID`         | Optional   | Enables Voice Agents status when all 3 agent IDs are set  |

Apply migrations in order from [`supabase/migrations/`](supabase/migrations/).

### Tech Stack

Vite 6 · React 19 · TypeScript (strict) · Onest · CSS variables · `@react-three/fiber` · Three.js (`RoomEnvironment` + `MeshPhysicalMaterial`) · Zod 4 · Vercel Functions (`bom1`) · Supabase Postgres (`ap-south-1`, `pg_cron`) · Sarvam AI (`saaras:v4`, `sarvam-prism`, `sarvam-105b-conversations`, `mayura:v1`, `bulbul:v3`) · Vitest · Playwright

---

_Built for practice and learning — feedback and scores are coaching aids, not guarantees of outcome._
