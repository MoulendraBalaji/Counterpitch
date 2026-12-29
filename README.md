# CounterPitch

**Voice sparring for interviews, salary negotiations, and client pitches — across 10 Indian languages plus English.**

> **Hackathon Track:** Sarvam AI Hackathon — _Learn a New Skill_  
> **Live Production App:** https://counterpitch.vercel.app  
> **Demo Video (15 s):** [demo/counterpitch-demo.mp4](demo/counterpitch-demo.mp4)  
> **Component Preview:** https://counterpitch.vercel.app/components _(20 reusable primitives × 8 states)_

---

## Problem

Reading interview guides or salary scripts does not train you to handle real-time push-back. Under pressure, people ramble, dodge the actual question, or forget concrete evidence — especially when switching between English and their first Indian language.

## Audience

- Job candidates preparing for technical or behavioral interviews (with optional job description pasting or PDF import).
- Professionals practicing salary and offer negotiations.
- Founders and sales leads rehearsing skeptical client pitches.
- Speakers who prefer practicing out loud in **10 Indian languages plus English**: Hindi, Bengali, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu, Gujarati, and Indian English.

## How It Teaches a Skill

CounterPitch runs a tight voice sparring loop that builds concise, evidence-backed answers:

1. **Opening question:** Picks or generates a scenario question (optionally tailored to a pasted or PDF-imported job description) and speaks it aloud.
2. **Timed answer:** You record up to **28 seconds** (or type) in any of 10 Indian languages plus English, with live waveform, countdown ring, and `Hint in my language`.
3. **Did you answer it? (Sarvam Prism):** Checks objectively whether your answer actually addressed the question (`answered: yes/no`), plus clarity and directness. If Prism says **no**, the server deterministically **caps the total score at 10/20** and explains why.
4. **Push-back & next question (Sarvam 105B + Bulbul):** Responds as **The Grill** (interview), **The Wall** (salary), or **The Sceptic** (pitch), streams real progress stages over SSE (`you_answer` → `judged` → `push_back`), scores `Clarity`, `Evidence`, `Empathy`, and `Brevity` (`0–5` each, total `/20` recomputed server-side), and speaks the rebuttal back.
5. **Targeted fix & retry loop:** Shows **one thing to fix next** from your lowest score. When total is under **12/20**, **Retry this question** becomes the primary button so you can answer the same prompt again and compare before vs after scores.
6. **Session summary:** Opens with **First score**, **Latest score** (with delta), **Strongest skill**, **Weakest skill**, and **One drill** — all computed strictly from stored turns, with copy/download plain-text export.

## Screenshots

| Landing (1280px light) | Practice workspace (1280px light) | Mobile practice (360px dark) |
| --- | --- | --- |
| ![CounterPitch landing page](screenshots/entry-1280-light.png) | ![CounterPitch practice workspace](screenshots/home-1280-light.png) | ![CounterPitch mobile practice screen](screenshots/home-360-dark.png) |

## Honest Limits

- **Not a hiring guarantee:** Scores and feedback are coaching aids computed by LLMs/Prism, not validated assessments of job performance or negotiation outcomes.
- **No permanent accounts or cross-device sync:** Sessions expire automatically after **1 hour** in Supabase Postgres and are cleared via the menu or scheduled cleanup.
- **PDF import limits:** Document AI accepts PDFs up to **3 MiB** and polls briefly for short 1-page job descriptions/resumes; longer scanned PDFs may return `processing` and ask you to retry.
- **Optional fallback on audio/Prism:** If Bulbul TTS is unavailable, the written rebuttal and score still return with an explicit `audioWarning`. If Sarvam Prism is unavailable, `prism` degrades gracefully to `null` (no cap applied).
- **Voice Agents not called in app code:** The app does not invoke Sarvam Voice Agents endpoints; `/api/health` only reports `voiceAgentsConfigured` if optional org/workspace/app IDs are set.
- **Live credential checks:** Unit tests and Playwright E2E run against `SARVAM_MOCK=1` / mocked routes. Production `/api/health` is verified live (`mode: "live"`), while real per-account Sarvam rate limits and Document AI multi-page parsing depend on your Sarvam plan.

---

## Sarvam AI APIs Actually Called

Every Sarvam call runs **server-side only** through [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) with the `api-subscription-key` header (never bundled into the browser).

| Product | Model | Endpoint(s) Called | Code File(s) |
| --- | --- | --- | --- |
| **Saaras** (Speech-to-Text) | `saaras:v4` | `POST /speech-to-text` | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`transcribeAudio`), [`api/transcribe.ts`](api/transcribe.ts) |
| **Dictate** (Clean STT toggle) | Dictate v2 | `POST /v2/dictate` *(falls back to Saaras on failure)* | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`dictateAudio`), [`api/transcribe.ts`](api/transcribe.ts) |
| **Sarvam 105B** (Sparring & Scoring) | `sarvam-105b-conversations` | `POST /v2/chat/completions` *(configurable via `SARVAM_CHAT_ENDPOINT`)* | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`chatComplete`), [`api/start.ts`](api/start.ts), [`api/turn.ts`](api/turn.ts) |
| **Sarvam Prism** (Answered check) | `sarvam-prism` | `POST /v2/systemone` | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`evaluateAnswerWithPrism`), [`api/turn.ts`](api/turn.ts) |
| **Mayura / Sarvam Translate** (Hint translation) | `mayura:v1` | `POST /translate` *(skipped for `en-IN`)* | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`translateText`), [`api/hint.ts`](api/hint.ts) |
| **Bulbul** (Text-to-Speech) | `bulbul:v3` | `POST /text-to-speech` *(2,500-char sentence-boundary trim; 8 lowercase speakers; pace `0.85–1.15`)* | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`synthesizeSpeech`), [`api/start.ts`](api/start.ts), [`api/turn.ts`](api/turn.ts), [`api/hint.ts`](api/hint.ts) |
| **Document AI** (PDF JD import) | Document AI v1 | `POST /doc-ai/v1/job/parse`, `GET /doc-ai/v1/job/{id}/status`, `GET /doc-ai/v1/job/{id}/results` | [`api/_lib/sarvam.ts`](api/_lib/sarvam.ts) (`startDocumentParseJob`, `getDocumentJobResult`), [`api/document.ts`](api/document.ts) |

### Supported Languages (10 Indian languages plus English)

`en-IN` Indian English · `hi-IN` हिन्दी · `bn-IN` বাংলা · `kn-IN` ಕನ್ನಡ · `ml-IN` മലയാളം · `mr-IN` मराठी · `od-IN` ଓଡ଼ିଆ · `pa-IN` ਪੰਜਾਬੀ · `ta-IN` தமிழ் · `te-IN` తెలుగు · `gu-IN` ગુજરાતી

---

## Architecture & Resilience

```mermaid
flowchart LR
  U["Browser (React 19 + Vite + lazy R3F)"] -->|"POST /api/session, /start, /transcribe, /hint, /document, /turn (SSE or JSON)"| V["Vercel Functions (bom1 Mumbai)"]
  V -->|"HMAC cookie + Origin + Zod + Namespaced Limits"| G["Shared wrapper (api/_lib/http.ts)"]
  G -->|"Advisory locks & 1h TTL sessions (RLS locked)"| S["Supabase Postgres (ap-south-1 Mumbai)"]
  G -->|"api-subscription-key (server-only)"| A["Sarvam AI (Saaras, Dictate, 105B, Prism, Translate, Bulbul, Document AI)"]
```

- **Performance:** `three.js` (`846.96 kB` raw / `227.50 kB` gzip) is isolated from React (`react-vendor`), excluded from `<link rel="modulepreload">`, deferred until browser idle on the landing page, and skipped completely when `Save-Data` is on. Initial landing JS dropped from **1,238.88 kB (348.38 kB gzip)** to **390.14 kB (119.25 kB gzip)**.
- **Real SSE progress:** `/api/turn` streams `you_answer`, `judged`, `push_back`, `result`, and `error` events when `Accept: text/event-stream` is sent, and keeps pure JSON for non-SSE callers.
- **Security & cost guards:** Strict CSP (no CDN scripts, inline scripts, import maps, or remote images), `HttpOnly; Secure; SameSite=Strict` signed session cookies, RLS-locked Supabase tables, `pg_advisory_xact_lock` + required `Idempotency-Key` on `/api/turn`, magic-byte validation on audio and `%PDF-` files, Zod validation **before** charging daily caps/buckets, per-API circuit breakers (`429` excluded from breaker), and `KILL_SWITCH=1`.
- **Accessibility & motion:** Onest 400/500 with Indic fallbacks, WCAG AA light/dark tokens, `44 px` minimum touch targets, `R`/`Ctrl+Enter`/`Esc` shortcuts, focus-trapped menus/dialogs, GPU-only transitions (`transform`/`opacity`), and full `prefers-reduced-motion` support.

---

## Verification (Latest Real Counts)

| Check | Result |
| --- | --- |
| `npm run typecheck` *(app, api, tests)* | Exit `0` (0 errors) |
| `npm run lint` *(`--max-warnings=0`)* | Exit `0` (0 errors, 0 warnings) |
| `SARVAM_MOCK=1 npm test` *(Vitest)* | **11 files · 63 / 63 passed** |
| `npm run build` *(Vite production bundle)* | Exit `0` |
| `npm run test:e2e` *(Playwright Chromium)* | **24 / 24 passed** |

---

## Local Setup

```bash
npm install
cp .env.example .env   # fill in your values (never commit .env)
npm run check:env      # verifies required env var names only
npm run dev            # Vite frontend on http://localhost:5173
vercel dev             # optional: run /api serverless routes locally
```

Apply SQL migrations in order from [`supabase/migrations/`](supabase/migrations/).

### Key Environment Variables

| Variable | Required | Default / Purpose |
| --- | --- | --- |
| `SARVAM_API_SUBSCRIPTION_KEY` | Yes (live) | Server-only Sarvam API key |
| `SUPABASE_URL` | Yes (live) | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (live) | Server-only service key |
| `SESSION_SECRET` | Yes (live) | Unique HMAC secret (`>= 16` chars) |
| `APP_ORIGIN` | Yes | Allowed origin(s), e.g. `https://counterpitch.vercel.app` |
| `SARVAM_CHAT_MODEL` | No | `sarvam-105b-conversations` |
| `SARVAM_CHAT_ENDPOINT` | No | `/v2/chat/completions` |
| `SARVAM_STT_MODEL` | No | `saaras:v4` |
| `SARVAM_TTS_MODEL` | No | `bulbul:v3` |
| `SARVAM_MOCK` | No | Set `1` for mock mode without spending credits |
| `RATE_LIMIT_IP_MAX` / `RATE_LIMIT_SESSION_MAX` | No | `600` / `30` |
| `SARVAM_BUCKET_PRISM_MAX` / `TRANSLATE_MAX` / `DICTATE_MAX` / `DOCAI_MAX` | No | `20` / `20` / `20` / `10` |
| `DAILY_GLOBAL_CAP` | No | `500` |
| `KILL_SWITCH` | No | Set `1` to pause all paid Sarvam calls |

_Built for practice and learning — feedback and scores are coaching aids, not guarantees of outcome._
