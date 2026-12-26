import { withJsonHandler, sendJson } from "./_lib/http.js";
import { TurnRequestSchema, type TurnResponse, TurnResponseSchema } from "../src/schemas/api.js";
import { chatComplete, synthesizeSpeech } from "./_lib/sarvam.js";
import { appendTurns } from "./_lib/session.js";
import { buildSystemPrompt, buildUserPrompt, extractJsonObject, ModelTurnOutputSchema, clampScore } from "./_lib/prompt.js";
import { AppError } from "./_lib/errors.js";
import { spendGateOrThrow } from "./_lib/limits.js";

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: TurnRequestSchema,
    requireSession: true,
    maxBodyBytes: 16_384,
    sarvamBucket: "chat", // primary spend gate; TTS is gated separately below.
    rateLimit: { max: 20, windowSec: 3600, scope: "both" },
  },
  async ({ requestId, session, res }, body) => {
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

    // Persist both turns in one DB round-trip in parallel with TTS (still waits for both).
    const persistPromise = appendTurns(
      session.id,
      [
        { role: "user", content: body.answer },
        { role: "assistant", content: modelOut.rebuttal },
      ],
      score,
      body.scenario,
    );

    // TTS: attempt after gating spend. If TTS fails, return text result with audio null
    // (UI shows explicit "audio unavailable" state) rather than discarding the scored text.
    const ttsPromise = (async (): Promise<{ audioBase64: string | null; audioMime: string | null; audioWarning: string | null }> => {
      try {
        await spendGateOrThrow("tts", requestId);
        const tts = await synthesizeSpeech({ text: modelOut.rebuttal, languageCode: body.languageCode });
        return { audioBase64: tts.audioBase64, audioMime: tts.mime, audioWarning: null };
      } catch {
        console.error(`[turn] ${requestId} tts_unavailable`);
        return {
          audioBase64: null,
          audioMime: null,
          audioWarning: "Audio narration is unavailable for this turn. The written rebuttal and score are ready.",
        };
      }
    })();

    const [, { audioBase64, audioMime, audioWarning }] = await Promise.all([persistPromise, ttsPromise]);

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

    // Validate outgoing payload (defense in depth).
    const out = TurnResponseSchema.safeParse(payload);
    if (!out.success) {
      throw new AppError({ code: "internal_error", status: 500, message: "Failed to build response.", expose: false });
    }

    sendJson(res, 200, out.data, requestId);
  },
);
