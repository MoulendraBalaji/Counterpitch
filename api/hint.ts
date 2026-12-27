import { withJsonHandler, sendJson } from "./_lib/http.js";
import { HintRequestSchema, HintResponseSchema, type HintResponse } from "../src/schemas/api.js";
import { synthesizeSpeech, translateText } from "./_lib/sarvam.js";
import { pickHintTip } from "./_lib/questions.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { AppError } from "./_lib/errors.js";

const HINT_DEADLINE_MS = 22_000;

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: HintRequestSchema,
    requireSession: true,
    maxBodyBytes: 4096,
    rateLimit: { route: "hint", ipMax: 200, sessionMax: 20, windowSec: 3600, scope: "both" },
  },
  async ({ res, requestId }, body) => {
    const deadlineMs = Date.now() + HINT_DEADLINE_MS;
    const baseTip = pickHintTip(body.scenario, body.difficulty);

    let tip = baseTip;
    let translated = false;
    if (body.languageCode !== "en-IN") {
      await spendGateOrThrow("translate", requestId);
      const tr = await translateText({
        text: baseTip,
        sourceLanguageCode: "en-IN",
        targetLanguageCode: body.languageCode,
        deadlineMs,
      });
      tip = tr.translatedText.slice(0, 600);
      translated = true;
    }

    let audioBase64: string | null = null;
    let audioMime: string | null = null;
    let audioWarning: string | null = null;
    try {
      await spendGateOrThrow("tts", requestId);
      const tts = await synthesizeSpeech({
        text: tip,
        languageCode: body.languageCode,
        speaker: body.speaker,
        pace: body.pace,
        deadlineMs,
      });
      audioBase64 = tts.audioBase64;
      audioMime = tts.mime;
    } catch {
      console.error(`[hint] ${requestId} tts_unavailable`);
      audioWarning = "Audio hint is unavailable right now. The written tip is ready.";
    }

    const payload: HintResponse = {
      requestId,
      tip,
      languageCode: body.languageCode,
      translated,
      audioBase64,
      audioMime,
      audioWarning,
    };

    const out = HintResponseSchema.safeParse(payload);
    if (!out.success) {
      throw new AppError({ code: "internal_error", status: 500, message: "Failed to build hint response.", expose: false });
    }
    sendJson(res, 200, out.data, requestId);
  },
);
