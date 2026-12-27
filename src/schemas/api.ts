import { z } from "zod";

export const ScenarioKindSchema = z.enum(["interview", "salary", "pitch"]);
export type ScenarioKind = z.infer<typeof ScenarioKindSchema>;

export const DifficultySchema = z.enum(["warm", "standard", "hard"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const SttModeSchema = z.enum(["transcribe", "dictate"]);
export type SttMode = z.infer<typeof SttModeSchema>;

/** Verified lowercase Bulbul v3 speaker names (Content Studio voice selector). */
export const BULBUL_SPEAKERS = ["shubh", "rahul", "priya", "neha", "kavya", "aditya", "rohan", "simran"] as const;
export const BulbulSpeakerSchema = z.enum(BULBUL_SPEAKERS);
export type BulbulSpeaker = z.infer<typeof BulbulSpeakerSchema>;

export const TtsPaceSchema = z.number().min(0.85).max(1.15);

export const LanguageCodeSchema = z.enum([
  "en-IN",
  "hi-IN",
  "bn-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
  "gu-IN",
]);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

/** What the browser is allowed to send. No history, no scores. */
export const PersonaSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[a-zA-Z0-9 .,'-]+$/, "Persona contains unsupported characters.");

export const JobDescriptionSchema = z
  .string()
  .trim()
  .max(2000, "Keep the job description under 2000 characters.");

export const PrismEvaluationSchema = z.object({
  answered: z.boolean(),
  answeredProb: z.number().min(0).max(1),
  clarityScore: z.number().min(0).max(5),
  directnessScore: z.number().min(0).max(5),
});
export type PrismEvaluation = z.infer<typeof PrismEvaluationSchema>;

export const StartRoundRequestSchema = z.object({
  scenario: ScenarioKindSchema,
  difficulty: DifficultySchema.default("standard"),
  languageCode: LanguageCodeSchema.default("en-IN"),
  mode: z.enum(["pick", "generate"]).optional(),
  persona: PersonaSchema.optional(),
  jobDescription: JobDescriptionSchema.optional(),
  speaker: BulbulSpeakerSchema.optional(),
  pace: TtsPaceSchema.optional(),
});
export type StartRoundRequest = z.infer<typeof StartRoundRequestSchema>;

export const StartRoundResponseSchema = z.object({
  requestId: z.string(),
  scenario: ScenarioKindSchema,
  difficulty: DifficultySchema,
  languageCode: LanguageCodeSchema,
  question: z.string().min(1).max(500),
  source: z.enum(["picked", "generated"]),
  audioBase64: z.string().max(8_000_000).nullable(),
  audioMime: z.string().max(40).nullable(),
  audioWarning: z.string().max(200).nullable(),
});
export type StartRoundResponse = z.infer<typeof StartRoundResponseSchema>;

export const HintRequestSchema = z.object({
  scenario: ScenarioKindSchema,
  difficulty: DifficultySchema.default("standard"),
  languageCode: LanguageCodeSchema.default("en-IN"),
  question: z.string().trim().max(500).optional(),
  speaker: BulbulSpeakerSchema.optional(),
  pace: TtsPaceSchema.optional(),
});
export type HintRequest = z.infer<typeof HintRequestSchema>;

export const HintResponseSchema = z.object({
  requestId: z.string(),
  tip: z.string().min(1).max(600),
  languageCode: LanguageCodeSchema,
  translated: z.boolean(),
  audioBase64: z.string().max(8_000_000).nullable(),
  audioMime: z.string().max(40).nullable(),
  audioWarning: z.string().max(200).nullable(),
});
export type HintResponse = z.infer<typeof HintResponseSchema>;

export const TurnRequestSchema = z.object({
  scenario: ScenarioKindSchema,
  difficulty: DifficultySchema.default("standard"),
  languageCode: LanguageCodeSchema.default("en-IN"),
  /** The user's spoken answer as text (transcribed client-side or via /api/transcribe). */
  answer: z
    .string()
    .trim()
    .min(1, "Say something first.")
    .max(1200, "Keep your answer under 1200 characters."),
  /** Optional: which persona/role to spar with. */
  persona: PersonaSchema.optional(),
  /** Optional: pasted job description to tailor feedback and follow-ups. */
  jobDescription: JobDescriptionSchema.optional(),
  /** When true, evaluate against the same currentQuestion and do not advance it. */
  retry: z.boolean().optional(),
  /** Optional Content Studio / Bulbul voice controls. */
  speaker: BulbulSpeakerSchema.optional(),
  pace: TtsPaceSchema.optional(),
});
export type TurnRequest = z.infer<typeof TurnRequestSchema>;

export const ScoreSchema = z.object({
  clarity: z.number().int().min(0).max(5),
  evidence: z.number().int().min(0).max(5),
  empathy: z.number().int().min(0).max(5),
  brevity: z.number().int().min(0).max(5),
  total: z.number().int().min(0).max(20),
  note: z.string().max(280),
});
export type Score = z.infer<typeof ScoreSchema>;

export const TurnStageSchema = z.enum(["you_answer", "judged", "push_back"]);
export type TurnStage = z.infer<typeof TurnStageSchema>;

export const TurnResponseSchema = z.object({
  requestId: z.string(),
  question: z.string().max(500).optional(),
  nextQuestion: z.string().max(500).optional(),
  isRetry: z.boolean().optional(),
  prism: PrismEvaluationSchema.nullable().optional(),
  transcript: z.string().max(1200),
  rebuttal: z.string().max(900),
  coaching: z.string().max(500),
  score: ScoreSchema,
  audioBase64: z.string().max(8_000_000).nullable(),
  audioMime: z.string().max(40).nullable(),
  audioWarning: z.string().max(200).nullable(),
});
export type TurnResponse = z.infer<typeof TurnResponseSchema>;

export const TranscribeResponseSchema = z.object({
  requestId: z.string(),
  transcript: z.string().max(4000),
  languageCode: z.string().max(12),
  mode: SttModeSchema.optional(),
});
export type TranscribeResponse = z.infer<typeof TranscribeResponseSchema>;

export const DocumentResponseSchema = z.object({
  requestId: z.string(),
  jobId: z.string(),
  status: z.enum(["completed", "processing"]),
  text: z.string().max(4000),
});
export type DocumentResponse = z.infer<typeof DocumentResponseSchema>;

export const ResetResponseSchema = z.object({
  requestId: z.string(),
  cleared: z.boolean(),
});

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const SessionStateSchema = z.object({
  id: z.string(),
  createdAt: z.number(),
  turns: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().max(1200),
    }),
  ).max(20),
  scores: z.array(ScoreSchema).max(20),
  scenario: ScenarioKindSchema.optional(),
  currentQuestion: z.string().max(500).nullable().optional(),
});
export type SessionState = z.infer<typeof SessionStateSchema>;
