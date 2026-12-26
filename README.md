# CounterPitch

Voice sparring app for interviews, salary talks, and pitches (Sarvam hackathon — "Learn a New Skill").

## What it is
CounterPitch lets you practice high-stakes conversations by voice. You pick a scenario, speak your answer, and get a spoken + scored rebuttal so you can iterate.

## Stack
- **Frontend:** Vite + React + TypeScript (strict), CSS variables, `@react-three/fiber` (orb)
- **API:** Vercel serverless functions in `/api`
- **State:** Supabase Postgres (`cp_sessions`, `cp_rate_limits`, atomic `cp_check_rate_limit` RPC, RLS locked to `service_role`) — 1h TTL
- **Validation:** zod
- **AI:** Sarvam AI (STT, chat, TTS) via a single server-side client
- **Tests:** Vitest (unit) + Playwright (e2e)

## Design
- Background `#eaf4ff`, ink `#1b2464`, orb `#5468ff`, mint `#0fae8e`, coral `#e8431f` (recording/alerts only)
- Dark mode supported
- Headings: Bricolage Grotesque. Body: Figtree.
- Original design, no stock template.

## Security model
- Sarvam API key is **server-only** (`SARVAM_API_SUBSCRIPTION_KEY`, never `VITE_`).
- Every request is validated: method, Origin, content-type, body size, zod schema, session, rate limit.
- Sessions: random ID in a signed `HttpOnly; Secure; SameSite=Strict` cookie. Conversation and scores live in Supabase Postgres (1h expiry, RLS enabled with no public policies). Browser-sent history/scores are never trusted.
- Model/transcript output is treated as untrusted text — never rendered as HTML.
- Responses are safe JSON with a request ID; no stack traces.
- Security headers set in `vercel.json` (strict CSP, HSTS, nosniff, referrer, frame-ancestors none, microphone=(self)).

## Reliability
- Every external call has a timeout and a typed error.
- Sarvam client: at most 2 retries with backoff + jitter for 429/503 (obeys `Retry-After`), no retry for 402, circuit breaker.
- Supabase down => paid calls refused (fail closed).
- `SARVAM_MOCK=1` serves deterministic mock responses for tests/dev without spending credits.

## Local setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill values.
3. `npm run dev` (Vite) and `vercel dev` (for `/api` routes) — or `npm run dev:vercel` if configured.
4. Run checks: `npm run typecheck && npm run lint && npm test && npm run build`

## Environment variables
See `.env.example`. Required for real mode: `SARVAM_API_SUBSCRIPTION_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, `APP_ORIGIN`.

## Tests
- `tests/unit/` — request wrapper, session, limits, Sarvam client, schema validation.
- `tests/e2e/` — Playwright smoke (`npm run test:e2e`, requires `npx playwright install chromium`).
- CI runs typecheck, lint, tests, build, `npm audit --audit-level=high`, and a secret scan on every push.

## Notes / verified against docs
- Sarvam auth uses `api-subscription-key` header (https://docs.sarvam.ai/api/getting-started/quickstart).
- STT `POST /speech-to-text` (multipart, recommended model `saaras:v4`, max 30s clip), TTS `POST /text-to-speech` (JSON, `output_audio_codec=mp3`, `bulbul:v3` default speaker `shubh` / `bulbul:v4-flash` default `shubh_enhi_ads`), Chat `POST /v1/chat/completions` (serves `sarvam-105b` and `sarvam-105b-conversations`). Auth via `api-subscription-key` header (https://docs.sarvam.ai/api-reference/*).
- 429 includes `Retry-After`; 402 means quota exhausted (no retry). (https://docs.sarvam.ai/api/getting-started/rate-limits, errors docs).
- Exact per-account dashboard limits vary; the app enforces its own conservative shared bucket below dashboard limits and a global daily spend/kill switch.
- Live mode requires a unique `SESSION_SECRET`; the built-in dev secret is only accepted with `SARVAM_MOCK=1`.
