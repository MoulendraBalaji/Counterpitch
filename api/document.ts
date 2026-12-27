import { z } from "zod";
import { withJsonHandler, sendJson } from "./_lib/http.js";
import { getEnv } from "./_lib/env.js";
import { AppError } from "./_lib/errors.js";
import { getDocumentJobResult, startDocumentParseJob } from "./_lib/sarvam.js";
import { spendGateOrThrow } from "./_lib/limits.js";
import { DocumentResponseSchema, LanguageCodeSchema } from "../src/schemas/api.js";

const DEFAULT_MAX_PDF_BYTES = 3_145_728; // 3 MiB
const MAX_BASE64_CHARS = Math.ceil(DEFAULT_MAX_PDF_BYTES / 3) * 4;
const MAX_DOC_BODY_BYTES = MAX_BASE64_CHARS + 1024;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const DocumentRequestSchema = z.object({
  languageCode: LanguageCodeSchema.default("en-IN"),
  pdfBase64: z.string().min(32).max(MAX_BASE64_CHARS).optional(),
  jobId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9._-]+$/).optional(),
}).refine((v) => Boolean(v.pdfBase64) !== Boolean(v.jobId), "Provide either pdfBase64 or jobId.");

function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default withJsonHandler(
  {
    allowedMethods: ["POST", "OPTIONS"],
    schema: DocumentRequestSchema,
    requireSession: true,
    maxBodyBytes: MAX_DOC_BODY_BYTES,
    rateLimit: { route: "docai", ipMax: 100, sessionMax: 10, windowSec: 3600, scope: "both" },
  },
  async ({ res, requestId }, body) => {
    const deadlineMs = Date.now() + 26_000;
    let jobId = body.jobId ?? "";

    if (body.pdfBase64) {
      const compact = body.pdfBase64.replace(/\s/g, "");
      if (!BASE64_RE.test(compact) || compact.length % 4 !== 0) {
        throw new AppError({ code: "bad_request", status: 400, message: "Invalid PDF encoding." });
      }
      const pdf = Buffer.from(compact, "base64");
      if (pdf.length === 0 || pdf.length > getEnv().MAX_AUDIO_BYTES) {
        throw new AppError({ code: "payload_too_large", status: 413, message: "PDF file is too large (max 3 MB)." });
      }
      if (!isPdfBuffer(pdf)) {
        throw new AppError({ code: "bad_request", status: 400, message: "File does not look like a valid PDF." });
      }
      await spendGateOrThrow("docai", requestId);
      const created = await startDocumentParseJob({
        pdf,
        fileName: "job-description.pdf",
        languageCode: body.languageCode,
        deadlineMs,
      });
      jobId = created.jobId;
    }

    // Poll briefly so short 1-page JDs/resumes finish in one round-trip.
    let result = await getDocumentJobResult({ jobId, deadlineMs });
    let polls = 0;
    while (result.status === "processing" && polls < 2 && deadlineMs - Date.now() > 4_000) {
      polls += 1;
      await sleep(1_500);
      result = await getDocumentJobResult({ jobId, deadlineMs });
    }

    const out = DocumentResponseSchema.safeParse({
      requestId,
      jobId: result.jobId,
      status: result.status,
      text: result.text,
    });
    if (!out.success) {
      throw new AppError({ code: "internal_error", status: 500, message: "Failed to build document response.", expose: false });
    }
    sendJson(res, 200, out.data, requestId);
  },
);
