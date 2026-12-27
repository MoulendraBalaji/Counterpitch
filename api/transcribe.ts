import { z } from "zod";
import { withJsonHandler, sendJson } from "./_lib/http.js";
import { getEnv } from "./_lib/env.js";
import { AppError } from "./_lib/errors.js";
import { dictateAudio, transcribeAudio } from "./_lib/sarvam.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { LanguageCodeSchema, SttModeSchema } from "../src/schemas/api.js";

// Single source of truth aligned with Vercel's 4.5 MB request body limit.
const DEFAULT_MAX_AUDIO_BYTES = 3_145_728; // 3 MiB
const MAX_BASE64_CHARS = Math.ceil(DEFAULT_MAX_AUDIO_BYTES / 3) * 4; // 4 MiB
const MAX_TRANSCRIBE_BODY_BYTES = MAX_BASE64_CHARS + 1024; // ~4.195 MB < 4.5 MB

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

/** Validates container magic bytes so non-audio payloads cannot spoof audio MIME types. */
function hasValidAudioSignature(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  const ascii = (start: number, end: number): string => buf.subarray(start, end).toString("ascii");

  switch (mime) {
    case "audio/wav":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE";
    case "audio/webm":
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    case "audio/ogg":
    case "audio/opus":
      return ascii(0, 4) === "OggS";
    case "audio/flac":
      return ascii(0, 4) === "fLaC";
    case "audio/mpeg":
      return ascii(0, 3) === "ID3" || (buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0);
    case "audio/mp4":
      return ascii(4, 8) === "ftyp";
    case "audio/aac":
      return (buf[0] === 0xff && ((buf[1] ?? 0) & 0xf0) === 0xf0) || ascii(4, 8) === "ftyp";
    default:
      return false;
  }
}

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
    .max(MAX_BASE64_CHARS, "Audio clip is too long."),
  sttMode: SttModeSchema.optional().default("transcribe"),
});

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: TranscribeAudioSchema,
    requireSession: true,
    maxBodyBytes: MAX_TRANSCRIBE_BODY_BYTES,
    sarvamBucket: "stt",
    rateLimit: { route: "stt", ipMax: 600, sessionMax: 30, windowSec: 3600, scope: "both" },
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
    if (!hasValidAudioSignature(audio, normalized.mime)) {
      throw new AppError({ code: "bad_request", status: 400, message: "Audio file signature does not match format." });
    }

    const deadlineMs = Date.now() + 26_000;
    let result;
    let usedMode: "transcribe" | "dictate" = body.sttMode;

    if (body.sttMode === "dictate") {
      try {
        await spendGateOrThrow("dictate", requestId);
        result = await dictateAudio({
          audio,
          mimeType: normalized.mime,
          fileName: `clip.${normalized.ext}`,
          languageCode: body.languageCode,
          deadlineMs,
        });
      } catch {
        console.warn(`[transcribe] ${requestId} dictate_fallback_to_saaras`);
        usedMode = "transcribe";
        result = await transcribeAudio({
          audio,
          mimeType: normalized.mime,
          fileName: `clip.${normalized.ext}`,
          languageCode: body.languageCode,
          deadlineMs,
        });
      }
    } else {
      result = await transcribeAudio({
        audio,
        mimeType: normalized.mime,
        fileName: `clip.${normalized.ext}`,
        languageCode: body.languageCode,
        deadlineMs,
      });
    }

    sendJson(res, 200, {
      requestId,
      transcript: result.transcript,
      languageCode: result.languageCode,
      mode: usedMode,
    }, requestId);
  },
);
