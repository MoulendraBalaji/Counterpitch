import { z } from "zod";

export const ScenarioKindSchema = z.enum(["interview", "salary", "pitch"]);
export type ScenarioKind = z.infer<typeof ScenarioKindSchema>;

export const DifficultySchema = z.enum(["warm", "standard", "hard"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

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

export const StartRoundRequestSchema = z.object({
  scenario: ScenarioKindSchema,
  difficulty: DifficultySchema.default("standard"),
  languageCode: LanguageCodeSchema.default("en-IN"),
  mode: z.enum(["pick", "generate"]).optional(),
  persona: PersonaSchema.optional(),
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
});
export type TranscribeResponse = z.infer<typeof TranscribeResponseSchema>;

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

