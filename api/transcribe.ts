import { z } from "zod";
import { withJsonHandler, sendJson } from "./_lib/http.ts";
import { getEnv } from "./_lib/env.ts";
import { AppError } from "./_lib/errors.ts";
import { transcribeAudio } from "./_lib/sarvam.ts";
import { LanguageCodeSchema } from "../src/schemas/api.ts";

/**
 * Accepts base64-encoded audio as JSON (fits the shared request wrapper:
 * method, origin, content-type, body size, zod, session, rate limit, spend gate).
 * Browser records audio and sends short clips (<= 30 seconds recommended by Sarvam).
 */
const TranscribeAudioSchema = z.object({
  languageCode: LanguageCodeSchema.default("en-IN"),
  mimeType: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^audio\/(wav|webm|ogg|mp3|mpeg|mp4|aac|flac|opus|x-wav)$/, "Unsupported audio format."),
  audioBase64: z
    .string()
    .min(32, "Audio is empty.")
    .max(7_000_000, "Audio clip is too long."),
});

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: TranscribeAudioSchema,
    requireSession: true,
    maxBodyBytes: 7_200_000,
    sarvamBucket: "stt",
    rateLimit: { max: 30, windowSec: 3600, scope: "both" },
  },
  async ({ res, requestId }, body) => {
    const compact = body.audioBase64.replace(/\s/g, "");
    if (!BASE64_RE.test(compact) || compact.length % 4 !== 0) {
      throw new AppError({ code: "bad_request", status: 400, message: "Invalid audio encoding." });
    }
    const audio = Buffer.from(compact, "base64");
    const maxAudio = getEnv().MAX_AUDIO_BYTES;
    if (audio.length === 0 || audio.length > maxAudio) {
      throw new AppError({ code: "payload_too_large", status: 413, message: "Audio clip is too large." });
    }

    const result = await transcribeAudio({
      audio,
      mimeType: body.mimeType,
      fileName: `clip.${body.mimeType.split("/")[1] ?? "wav"}`,
      languageCode: body.languageCode,
    });

    sendJson(res, 200, {
      requestId,
      transcript: result.transcript,
      languageCode: result.languageCode,
    }, requestId);
  },
);
