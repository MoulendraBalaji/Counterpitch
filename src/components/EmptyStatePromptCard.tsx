import type { ReactElement } from "react";
import type { ScenarioKind } from "../schemas/api";
import { Button } from "./ui";

const STARTER_PROMPTS: Record<ScenarioKind, ReadonlyArray<string>> = {
  interview: [
    "I cut API p99 latency by 40% by adding read-through caching and monitoring cache hit ratios.",
    "We shipped the payments rewrite two weeks early by scoping out non-critical reporting first.",
  ],
  salary: [
    "Based on market bands for this scope and the revenue project I led, I'm targeting 18% above base.",
    "I'd like to align total comp with senior scope — if base is capped, can we discuss a sign-on bonus?",
  ],
  pitch: [
    "Finance teams waste 6 hours every week reconciling invoices; we automate 90% in one afternoon.",
    "Without fixing onboarding drop-off now, you leave roughly 22% of activated signups on the table.",
  ],
};

export interface EmptyStatePromptCardProps {
  scenario: ScenarioKind;
  disabled?: boolean;
  onUsePrompt: (prompt: string) => void;
  onFocusAnswer: () => void;
}

/** Scenario-aware empty state with clickable starter answers to jump-start sparring. */
export function EmptyStatePromptCard({
  scenario,
  disabled = false,
  onUsePrompt,
  onFocusAnswer,
}: EmptyStatePromptCardProps): ReactElement {
  const prompts = STARTER_PROMPTS[scenario];

  return (
    <div className="empty-prompt-card" aria-label="Starter prompts">
      <div className="empty-icon" aria-hidden="true">+</div>
      <h3 style={{ fontSize: "1.1rem" }}>Ready to spar?</h3>
      <p className="ui-note" style={{ maxWidth: "42ch", margin: 0 }}>
        Give your answer out loud or pick a starter below. Your session lives privately in Supabase for one hour.
      </p>
      <div className="starter-list">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="starter-chip"
            disabled={disabled}
            onClick={() => { onUsePrompt(prompt); }}
          >
            {prompt}
          </button>
        ))}
      </div>
      <Button
        label="Focus your answer"
        variant="secondary"
        disabled={disabled}
        onClick={onFocusAnswer}
      />
    </div>
  );
}
