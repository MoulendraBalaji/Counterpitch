import { z } from "zod";
import { withJsonHandler, sendJson } from "./_lib/http.js";
import { getEnv } from "./_lib/env.js";
import { AppError } from "./_lib/errors.js";
import { transcribeAudio } from "./_lib/sarvam.js";
import { LanguageCodeSchema } from "../src/schemas/api.js";

const MIME_TO_EXT: Readonly<Record<string, { mime: string; ext: string }>> = {
  "audio/wav": { mime: "audio/wav", ext: "wav" },
  "audio/x-wav": { mime: "audio/wav", ext: "wav" },
  "audio/wave": { mime: "audio/wav", ext: "wav" },
  "audio/webm": { mime: "audio/webm", ext: "webm" },
  "audio/ogg": { mime: "audio/ogg", ext: "ogg" },
  "audio/opus": { mime: "audio/opus", ext: "opus" },
  "audio/mp3": { mime: "audio/mpeg", ext: "mp3" },
  "audio/mpeg": { mime: "audio/mpeg", ext: "mp3" },
  "audio/mp4": { mime: "audio/mp4", ext: "m4a" },
  "audio/x-m4a": { mime: "audio/mp4", ext: "m4a" },
  "audio/m4a": { mime: "audio/mp4", ext: "m4a" },
  "audio/aac": { mime: "audio/aac", ext: "aac" },
  "audio/flac": { mime: "audio/flac", ext: "flac" },
};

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
    .max(128)
    .transform((raw) => raw.split(";")[0]?.trim().toLowerCase() ?? "")
    .refine((base) => base in MIME_TO_EXT, "Unsupported audio format."),
  audioBase64: z
    .string()
    .min(32, "Audio is empty.")
    .max(5_800_000, "Audio clip is too long."),
});

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: TranscribeAudioSchema,
    requireSession: true,
    // Keep under Vercel's request size cap while fitting a 28s voice clip.
    maxBodyBytes: 4_400_000,
    sarvamBucket: "stt",
    rateLimit: { max: 30, windowSec: 3600, scope: "both" },
  },
  async ({ res, requestId }, body) => {
    const normalized = MIME_TO_EXT[body.mimeType];
    if (!normalized) {
      throw new AppError({ code: "bad_request", status: 400, message: "Unsupported audio format." });
    }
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
      mimeType: normalized.mime,
      fileName: `clip.${normalized.ext}`,
      languageCode: body.languageCode,
    });

    sendJson(res, 200, {
      requestId,
      transcript: result.transcript,
      languageCode: result.languageCode,
    }, requestId);
  },
);
