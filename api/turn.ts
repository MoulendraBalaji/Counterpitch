import { withJsonHandler, sendJson } from "./_lib/http.js";
import { TurnRequestSchema, type TurnResponse, TurnResponseSchema } from "../src/schemas/api.js";
import { chatComplete, synthesizeSpeech } from "./_lib/sarvam.js";
import { appendTurnAtomic, beginTurn, releaseTurn } from "./_lib/session.js";
import { buildSystemPrompt, buildUserPrompt, extractJsonObject, ModelTurnOutputSchema, clampScore } from "./_lib/prompt.js";
import { AppError } from "./_lib/errors.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { readHeader } from "./_lib/request.js";

const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9._:-]{8,128}$/;
// Stay comfortably inside vercel.json maxDuration (30s) so we return clean JSON.
const TURN_DEADLINE_MS = 26_000;

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: TurnRequestSchema,
    requireSession: true,
    maxBodyBytes: 16_384,
    sarvamBucket: "chat", // primary spend gate; TTS is gated separately below.
    rateLimit: { route: "turn", ipMax: 400, sessionMax: 20, windowSec: 3600, scope: "both" },
  },
  async ({ req, requestId, session, res }, body) => {
    const rawKey = readHeader(req, "idempotency-key")?.trim();
    if (!rawKey || !IDEMPOTENCY_KEY_RE.test(rawKey)) {
      throw new AppError({
        code: "bad_request",
        status: 400,
        message: "A valid Idempotency-Key header is required.",
      });
    }

    const deadlineMs = Date.now() + TURN_DEADLINE_MS;
    const lock = await beginTurn(session.id, rawKey);
    if (lock.state === "completed") {
      const cached = TurnResponseSchema.safeParse(lock.response);
      if (cached.success) {
        sendJson(res, 200, cached.data, requestId);
        return;
      }
      throw new AppError({ code: "conflict", status: 409, message: "Turn already processed." });
    }
    if (lock.state === "in_progress") {
      throw new AppError({
        code: "conflict",
        status: 409,
        message: "This turn is already being processed. Please wait.",
      });
    }

    let persisted = false;
    try {
      // Build messages from server-side history only. Never trust client history.
      const system = buildSystemPrompt({
        scenario: body.scenario,
        difficulty: body.difficulty,
        persona: body.persona,
      });

      // Keep last 6 turns (3 exchanges) for context.
      const history = session.turns.slice(-6).map((t) => ({
        role: t.role,
        content: t.content,
      }));

      const messages = [
        { role: "system" as const, content: system },
        ...history,
        { role: "user" as const, content: buildUserPrompt(body.answer) },
      ];

      const chat = await chatComplete({
        messages,
        maxTokens: 350,
        temperature: 0.4,
        deadlineMs,
      });

      // Parse model output strictly. No invented score - if invalid, fail.
      let parsedModel: unknown;
      try {
        parsedModel = extractJsonObject(chat.content);
      } catch {
        throw new AppError({
          code: "upstream_error",
          status: 502,
          message: "The coach returned an unreadable response. Please try again.",
        });
      }
      const validated = ModelTurnOutputSchema.safeParse(parsedModel);
      if (!validated.success) {
        throw new AppError({
          code: "upstream_error",
          status: 502,
          message: "The coach returned an invalid response. Please try again.",
        });
      }

      const modelOut = validated.data;
      const score = clampScore(modelOut.score);

      // TTS: attempt within remaining overall turn deadline.
      let audioBase64: string | null = null;
      let audioMime: string | null = null;
      let audioWarning: string | null = null;
      try {
        await spendGateOrThrow("tts", requestId);
        const tts = await synthesizeSpeech({
          text: modelOut.rebuttal,
          languageCode: body.languageCode,
          deadlineMs,
        });
        audioBase64 = tts.audioBase64;
        audioMime = tts.mime;
      } catch {
        console.error(`[turn] ${requestId} tts_unavailable`);
        audioWarning = "Audio narration is unavailable for this turn. The written rebuttal and score are ready.";
      }

      const payload: TurnResponse = {
        requestId,
        transcript: body.answer,
        rebuttal: modelOut.rebuttal,
        coaching: modelOut.coaching,
        score,
        audioBase64,
        audioMime,
        audioWarning,
      };

      const out = TurnResponseSchema.safeParse(payload);
      if (!out.success) {
        throw new AppError({ code: "internal_error", status: 500, message: "Failed to build response.", expose: false });
      }

      // Append both turns + score + completed idempotency record atomically under per-session lock.
      await appendTurnAtomic({
        sessionId: session.id,
        idempotencyKey: rawKey,
        userContent: body.answer,
        assistantContent: modelOut.rebuttal,
        score,
        scenario: body.scenario,
        response: out.data,
      });
      persisted = true;

      sendJson(res, 200, out.data, requestId);
    } finally {
      if (!persisted) {
        await releaseTurn(session.id, rawKey);
      }
    }
  },
);
