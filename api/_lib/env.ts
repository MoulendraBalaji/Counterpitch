import { z } from "zod";

const DEV_SESSION_SECRET = "dev-insecure-secret-change-me-please-123456";

const EnvSchema = z.object({
  APP_ORIGIN: z.string().default("http://localhost:5173"),
  SESSION_SECRET: z.string().min(16).default(DEV_SESSION_SECRET),
  SARVAM_API_SUBSCRIPTION_KEY: z.string().optional().default(""),
  SARVAM_BASE_URL: z.url().default("https://api.sarvam.ai"),
  SARVAM_STT_MODEL: z.string().default("saaras:v4"),
  SARVAM_TTS_MODEL: z.string().default("bulbul:v3"),
  SARVAM_CHAT_MODEL: z.string().default("sarvam-105b-conversations"),
  SARVAM_CHAT_ENDPOINT: z.string().default("/v2/chat/completions"),
  SARVAM_MOCK: z.string().default("0"),
  SARVAM_ORG_ID: z.string().optional().default(""),
  SARVAM_WORKSPACE_ID: z.string().optional().default(""),
  SARVAM_AGENT_APP_ID: z.string().optional().default(""),
  SUPABASE_URL: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  RATE_LIMIT_SESSION_MAX: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_SESSION_WINDOW_SEC: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_IP_MAX: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_IP_WINDOW_SEC: z.coerce.number().int().positive().default(3600),
  DAILY_GLOBAL_CAP: z.coerce.number().int().positive().default(500),
  KILL_SWITCH: z.string().default("0"),
  SARVAM_BUCKET_STT_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_TTS_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_CHAT_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_PRISM_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_TRANSLATE_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_DICTATE_MAX: z.coerce.number().int().positive().default(20),
  SARVAM_BUCKET_DOCAI_MAX: z.coerce.number().int().positive().default(10),
  SARVAM_BUCKET_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  MAX_BODY_BYTES: z.coerce.number().int().positive().default(65536),
  // 3 MiB raw audio -> 4 MiB base64 -> fits safely inside Vercel's 4.5 MB request body limit.
  MAX_AUDIO_BYTES: z.coerce.number().int().positive().default(3_145_728),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  // Only read from process.env (server-side). Never expose to client.
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Don't throw raw zod details to clients; this is a server boot issue.
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  if (parsed.data.SARVAM_MOCK !== "1" && parsed.data.SESSION_SECRET === DEV_SESSION_SECRET) {
    throw new Error("SESSION_SECRET must be set to a unique secret outside mock mode.");
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvForTests(): void {
  cached = null;
}

export function isMockMode(): boolean {
  return getEnv().SARVAM_MOCK === "1";
}

export function isKillSwitchOn(): boolean {
  return getEnv().KILL_SWITCH === "1";
}
