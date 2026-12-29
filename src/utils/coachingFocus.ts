import type { Score } from "../schemas/api";

export type SkillKey = "clarity" | "evidence" | "empathy" | "brevity";

export interface SkillMeta {
  key: SkillKey;
  label: string;
  fixNext: string;
  drill: string;
}

const SKILLS: ReadonlyArray<SkillMeta> = [
  {
    key: "clarity",
    label: "Clarity",
    fixNext: "State your direct answer in the first sentence before giving context.",
    drill: "One-line headline drill: answer the question in 15 words or fewer, then add one supporting sentence.",
  },
  {
    key: "evidence",
    label: "Evidence",
    fixNext: "Add one concrete number, outcome, or real trade-off to back up your claim.",
    drill: "Metric anchor drill: rewrite your weakest claim with one baseline number, one action, and one result.",
  },
  {
    key: "empathy",
    label: "Empathy",
    fixNext: "Acknowledge the other person's concern or constraint before defending your point.",
    drill: "Mirror-then-answer drill: open with one sentence naming their risk, then give your recommendation.",
  },
  {
    key: "brevity",
    label: "Brevity",
    fixNext: "Cut filler setup and finish your core point in 28 seconds or less.",
    drill: "28-second sprint: record the same answer twice and delete the slowest sentence on the second take.",
  },
];

export interface SkillFocus extends SkillMeta {
  value: number;
}

/** Deterministic lowest skill derived strictly from the stored score. */
export function getLowestSkill(score: Pick<Score, SkillKey>): SkillFocus {
  let lowest = SKILLS[0] as SkillMeta;
  let lowestVal = score[lowest.key];
  for (const skill of SKILLS) {
    if (score[skill.key] < lowestVal) {
      lowest = skill;
      lowestVal = score[skill.key];
    }
  }
  return { ...lowest, value: lowestVal };
}

/** Strongest and weakest skill computed strictly from stored turn averages. */
export function summarizeSkills(
  averages: Record<SkillKey, number>,
): { strongest: SkillFocus; weakest: SkillFocus } {
  let strongest = SKILLS[0] as SkillMeta;
  let weakest = SKILLS[0] as SkillMeta;
  for (const skill of SKILLS) {
    if (averages[skill.key] > averages[strongest.key]) strongest = skill;
    if (averages[skill.key] < averages[weakest.key]) weakest = skill;
  }
  return {
    strongest: { ...strongest, value: averages[strongest.key] },
    weakest: { ...weakest, value: averages[weakest.key] },
  };
}
