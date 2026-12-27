import type { Difficulty, LanguageCode, ScenarioKind } from "../../src/schemas/api.js";
import { LANGUAGES } from "../../src/schemas/languages.js";

export const OPENING_QUESTIONS: Record<ScenarioKind, Record<Difficulty, ReadonlyArray<string>>> = {
  interview: {
    warm: [
      "Tell me about a project you're proud of and what made your contribution matter.",
      "Walk me through a time a teammate disagreed with you and how you resolved it.",
    ],
    standard: [
      "Walk me through a project where you had to make a hard trade-off under a tight deadline.",
      "Tell me about a technical decision you owned that later needed to change — what did you do?",
    ],
    hard: [
      "What is the biggest mistake you shipped in the last year, and why should I trust it won't happen here?",
      "If I ask your last manager for the one gap holding you back, what will they say?",
    ],
  },
  salary: {
    warm: [
      "What range would feel fair to you for this role, and how did you arrive at it?",
      "What parts of the offer matter most to you beyond base pay?",
    ],
    standard: [
      "What number are you targeting, and what evidence makes you confident in it?",
      "We already stretched our band to make this offer. Why should we move higher?",
    ],
    hard: [
      "Other strong candidates accepted below your ask. Give me one concrete reason to pay you more.",
      "We have a strict cap on base salary this quarter. Walk me through why we should ask the VP for an exception.",
    ],
  },
  pitch: {
    warm: [
      "In one sentence, who feels this problem most painfully and how do they solve it today?",
      "What first signal showed you people actually wanted this built?",
    ],
    standard: [
      "Why should I care about this now, and what happens if I do nothing?",
      "What is the riskiest assumption in your business model, and how are you testing it?",
    ],
    hard: [
      "Three well-funded incumbents could ship this next quarter. Why do you win anyway?",
      "Your retention is fine for early adopters, but why will mainstream buyers switch and pay?",
    ],
  },
};

const LANGUAGE_MAP = new Map(LANGUAGES.map((l) => [l.value, l]));

export function pickOpeningQuestion(scenario: ScenarioKind, difficulty: Difficulty): string {
  const pool = OPENING_QUESTIONS[scenario][difficulty];
  return pool[0] ?? "Walk me through your approach and the outcome you delivered.";
}

export function pickAlternateQuestion(scenario: ScenarioKind, difficulty: Difficulty, previous?: string | null): string {
  const pool = OPENING_QUESTIONS[scenario][difficulty];
  if (pool.length <= 1) return pool[0] ?? "Walk me through your approach and the outcome you delivered.";
  const other = pool.find((q) => q !== previous);
  return other ?? pool[0] ?? "Walk me through your approach and the outcome you delivered.";
}

export function buildOpeningQuestionPrompt(opts: {
  scenario: ScenarioKind;
  difficulty: Difficulty;
  languageCode: LanguageCode;
  persona?: string;
}): { system: string; user: string } {
  const lang = LANGUAGE_MAP.get(opts.languageCode);
  const langInstruction = opts.languageCode === "en-IN"
    ? "Write the question in natural Indian English (en-IN)."
    : `Write the question in ${lang?.label ?? opts.languageCode} (${lang?.native ?? opts.languageCode}, code ${opts.languageCode}). Common English workplace/technical terms are allowed for natural code-mixing, but do NOT write the whole question in English.`;
  const persona = opts.persona ? `You are role-playing as: ${opts.persona}.` : "You are a sharp, realistic counterpart.";
  return {
    system: [
      "You are CounterPitch, a voice sparring partner.",
      persona,
      `Scenario: ${opts.scenario}. Difficulty: ${opts.difficulty}.`,
      langInstruction,
      "Ask ONE concise, high-stakes opening question (<= 30 words) that makes the candidate answer with specifics.",
      "Do not include greetings, numbering, quotes, markdown, or HTML. Return ONLY the single question sentence ending with a question mark.",
    ].join("\n"),
    user: "Generate the opening sparring question now.",
  };
}
