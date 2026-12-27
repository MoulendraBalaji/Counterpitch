import { withJsonHandler, sendJson } from "./_lib/http.js";
import { StartRoundRequestSchema, StartRoundResponseSchema, type StartRoundResponse } from "../src/schemas/api.js";
import { chatComplete, synthesizeSpeech } from "./_lib/sarvam.js";
import { saveSession } from "./_lib/session.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { isMockMode } from "./_lib/env.js";
import {
  buildOpeningQuestionPrompt,
  pickAlternateQuestion,
  pickOpeningQuestion,
} from "./_lib/questions.js";
import { AppError } from "./_lib/errors.js";

const START_DEADLINE_MS = 24_000;

function sanitizeGeneratedQuestion(raw: string): string {
  const cleaned = raw
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const capped = cleaned.slice(0, 500);
  return capped.endsWith("?") ? capped : `${capped}?`.slice(0, 500);
}

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: StartRoundRequestSchema,
    requireSession: true,
    maxBodyBytes: 4096,
    rateLimit: { route: "start", ipMax: 200, sessionMax: 30, windowSec: 3600, scope: "both" },
  },
  async ({ res, requestId, session }, body) => {
    const deadlineMs = Date.now() + START_DEADLINE_MS;
    const hasJd = Boolean(body.jobDescription && body.jobDescription.trim().length > 0);
    const shouldGenerate =
      body.mode === "generate" || hasJd || (body.mode !== "pick" && body.languageCode !== "en-IN");

    let question: string;
    let source: "picked" | "generated" = "picked";

    if (shouldGenerate && !isMockMode()) {
      await spendGateOrThrow("chat", requestId);
      const prompt = buildOpeningQuestionPrompt({
        scenario: body.scenario,
        difficulty: body.difficulty,
        languageCode: body.languageCode,
        persona: body.persona,
        jobDescription: body.jobDescription,
      });
      const generated = await chatComplete({
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        maxTokens: 200,
        temperature: 0.6,
        deadlineMs,
      });
      const cleaned = sanitizeGeneratedQuestion(generated.content);
      if (!cleaned) {
        throw new AppError({
          code: "upstream_error",
          status: 502,
          message: "Could not generate an opening question. Please try again.",
        });
      }
      question = cleaned;
      source = "generated";
    } else if (shouldGenerate && isMockMode()) {
      question = pickAlternateQuestion(body.scenario, body.difficulty, session.currentQuestion);
      source = "generated";
    } else {
      question = session.currentQuestion && body.mode !== "pick" && session.scenario === body.scenario
        ? session.currentQuestion
        : pickOpeningQuestion(body.scenario, body.difficulty);
      source = "picked";
    }

    // Store opening question in the session before synthesizing audio.
    await saveSession({
      ...session,
      scenario: body.scenario,
      currentQuestion: question,
    });

    let audioBase64: string | null = null;
    let audioMime: string | null = null;
    let audioWarning: string | null = null;
    try {
      await spendGateOrThrow("tts", requestId);
      const tts = await synthesizeSpeech({
        text: question,
        languageCode: body.languageCode,
        speaker: body.speaker,
        pace: body.pace,
        deadlineMs,
      });
      audioBase64 = tts.audioBase64;
      audioMime = tts.mime;
    } catch {
      console.error(`[start] ${requestId} tts_unavailable`);
      audioWarning = "Audio narration is unavailable for this question. Read it above and begin when ready.";
    }

    const payload: StartRoundResponse = {
      requestId,
      scenario: body.scenario,
      difficulty: body.difficulty,
      languageCode: body.languageCode,
      question,
      source,
      audioBase64,
      audioMime,
      audioWarning,
    };

    const out = StartRoundResponseSchema.safeParse(payload);
    if (!out.success) {
      throw new AppError({ code: "internal_error", status: 500, message: "Failed to build response.", expose: false });
    }

    sendJson(res, 200, out.data, requestId);
  },
);
