import { withJsonHandler, sendJson } from "./_lib/http.js";
import { TurnRequestSchema, type TurnResponse, TurnResponseSchema } from "../src/schemas/api.js";
import { chatComplete, evaluateAnswerWithPrism, synthesizeSpeech } from "./_lib/sarvam.js";
import { appendTurnAtomic, beginTurn, releaseTurn } from "./_lib/session.js";
import {
  buildSystemPrompt,
  buildUserPrompt,
  capScoreIfUnanswered,
  clampScore,
  extractJsonObject,
  ModelTurnOutputSchema,
  normalizeRebuttalAndNextQuestion,
  type ModelTurnOutput,
} from "./_lib/prompt.js";
import { pickAlternateQuestion, pickOpeningQuestion } from "./_lib/questions.js";
import { AppError } from "./_lib/errors.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { readHeader } from "./_lib/request.js";

const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9._:-]{8,128}$/;
// Stay comfortably inside vercel.json maxDuration (30s) so we return clean JSON.
const TURN_DEADLINE_MS = 26_000;
const TURN_MAX_TOKENS = 700;

function parseModelTurn(raw: string): ModelTurnOutput | null {
  try {
    const parsed = extractJsonObject(raw);
    const validated = ModelTurnOutputSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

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
      // Every turn tells the model the exact question being answered.
      const questionBeingAnswered =
        session.currentQuestion?.trim() || pickOpeningQuestion(body.scenario, body.difficulty);

      // Run Sarvam Prism objective check before chatComplete so it steers the push-back.
      // Fail gracefully to null if Prism is unavailable or rate-limited so scoring still works.
      let prism: Awaited<ReturnType<typeof evaluateAnswerWithPrism>> | null = null;
      try {
        await spendGateOrThrow("prism", requestId);
        prism = await evaluateAnswerWithPrism({
          question: questionBeingAnswered,
          answer: body.answer,
          deadlineMs: Math.min(deadlineMs, Date.now() + 6_000),
        });
      } catch {
        console.warn(`[turn] ${requestId} prism_unavailable`);
      }

      // Build messages from server-side history only. Keep history inside the user prompt
      // as plain reference lines so prior assistant text never pulls the model away from JSON.
      const system = buildSystemPrompt({
        scenario: body.scenario,
        difficulty: body.difficulty,
        languageCode: body.languageCode,
        persona: body.persona,
      });
      const userPrompt = buildUserPrompt(
        body.answer,
        questionBeingAnswered,
        session.turns.slice(-6),
        {
          jobDescription: body.jobDescription,
          prism,
        },
      );

      const messages = [
        { role: "system" as const, content: system },
        { role: "user" as const, content: userPrompt },
      ];

      const firstChat = await chatComplete({
        messages,
        maxTokens: TURN_MAX_TOKENS,
        temperature: 0.4,
        deadlineMs,
      });

      // Strictly parse JSON; on invalid JSON retry ONCE before failing with 502.
      let modelOut = parseModelTurn(firstChat.content);
      if (!modelOut && deadlineMs - Date.now() > 1500) {
        console.warn(`[turn] ${requestId} invalid_json_retrying_once`);
        const retryChat = await chatComplete({
          messages: [
            ...messages,
            {
              role: "user" as const,
              content:
                "Your previous response was not valid JSON matching the required schema. Reply ONLY with a single valid JSON object with keys rebuttal, nextQuestion, coaching, and score (clarity, evidence, empathy, brevity integers 0-5, total equal to their sum, note string). No markdown or extra text.",
            },
          ],
          maxTokens: TURN_MAX_TOKENS,
          temperature: 0.1,
          deadlineMs,
        });
        modelOut = parseModelTurn(retryChat.content);
      }

      if (!modelOut) {
        throw new AppError({
          code: "upstream_error",
          status: 502,
          message: "The coach returned an invalid response. Please try again.",
        });
      }

      const fallbackFollowUp = pickAlternateQuestion(body.scenario, body.difficulty, questionBeingAnswered);
      const normalized = normalizeRebuttalAndNextQuestion(modelOut, fallbackFollowUp);
      const isRetry = body.retry === true;
      // On retry, keep currentQuestion anchored so the learner can compare before & after on the same prompt.
      const nextQuestion = isRetry ? questionBeingAnswered : normalized.nextQuestion;
      const rebuttal = normalized.rebuttal;
      const rawScore = clampScore(modelOut.score);
      const score = capScoreIfUnanswered(rawScore, prism?.answered ?? true);

      // TTS: attempt within remaining overall turn deadline.
      let audioBase64: string | null = null;
      let audioMime: string | null = null;
      let audioWarning: string | null = null;
      try {
        await spendGateOrThrow("tts", requestId);
        const tts = await synthesizeSpeech({
          text: rebuttal,
          languageCode: body.languageCode,
          speaker: body.speaker,
          pace: body.pace,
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
        question: questionBeingAnswered,
        nextQuestion,
        isRetry,
        prism,
        transcript: body.answer,
        rebuttal,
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

      // Append both turns + score + new currentQuestion + completed idempotency record atomically.
      await appendTurnAtomic({
        sessionId: session.id,
        idempotencyKey: rawKey,
        userContent: body.answer,
        assistantContent: rebuttal,
        score,
        scenario: body.scenario,
        currentQuestion: nextQuestion,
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
