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
import { AppError, toSafeError } from "./_lib/errors.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { readHeader } from "./_lib/request.js";
import type { TurnStage } from "../src/schemas/api.js";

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
    const wantsSse = typeof res.write === "function" && (readHeader(req, "accept") ?? "").includes("text/event-stream");
    const streamState = { started: false };
    const writeEvent = (event: "stage" | "result" | "error", data: unknown): void => {
      if (!streamState.started || typeof res.write !== "function") return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const startStream = (): void => {
      if (!wantsSse || streamState.started) return;
      res.status(200);
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Request-Id", requestId);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.flushHeaders?.();
      streamState.started = true;
    };
    const emitStage = (stage: TurnStage): void => {
      writeEvent("stage", { stage });
    };

    const tStart = Date.now();
    let prismMs = 0;
    let chatMs = 0;
    let ttsMs = 0;

    try {
      startStream();
      emitStage("you_answer");

      // Every turn tells the model the exact question being answered.
      const questionBeingAnswered =
        session.currentQuestion?.trim() || pickOpeningQuestion(body.scenario, body.difficulty);

      // Run Sarvam Prism objective check before chatComplete so it steers the push-back.
      // Fail gracefully to null if Prism is unavailable or rate-limited so scoring still works.
      let prism: Awaited<ReturnType<typeof evaluateAnswerWithPrism>> | null = null;
      const tPrism = Date.now();
      try {
        await spendGateOrThrow("prism", requestId);
        prism = await evaluateAnswerWithPrism({
          question: questionBeingAnswered,
          answer: body.answer,
          deadlineMs: Math.min(deadlineMs, Date.now() + 6_000),
        });
      } catch {
        console.warn(`[turn] ${requestId} prism_unavailable`);
      } finally {
        prismMs = Date.now() - tPrism;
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

      const tChat = Date.now();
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
      chatMs = Date.now() - tChat;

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

      emitStage("judged");

      // TTS: attempt within remaining overall turn deadline.
      emitStage("push_back");
      const tTts = Date.now();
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
      } finally {
        ttsMs = Date.now() - tTts;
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

      if (process.env.SARVAM_MOCK !== "1") {
        console.warn(
          `[turn-timing] ${requestId} prism=${String(prismMs)}ms chat=${String(chatMs)}ms tts=${String(ttsMs)}ms total=${String(Date.now() - tStart)}ms sse=${String(streamState.started)}`,
        );
      }

      if (streamState.started) {
        writeEvent("result", out.data);
        res.end();
      } else {
        sendJson(res, 200, out.data, requestId);
      }
    } catch (err) {
      if (streamState.started) {
        const safe = toSafeError(err, requestId);
        console.error(`[api] ${requestId} stream_error ${err instanceof AppError ? err.code : "internal_error"}`);
        writeEvent("error", safe.body);
        res.end();
        return;
      }
      throw err;
    } finally {
      if (!persisted) {
        await releaseTurn(session.id, rawKey);
      }
    }
  },
);
