import type { ReactElement } from "react";

export interface AnswerDiffHighlighterProps {
  previous: string;
  current: string;
  label?: string;
}

interface DiffToken {
  kind: "same" | "add" | "del";
  text: string;
}

function tokenizeWords(text: string): string[] {
  return text.trim().split(/\s+/).filter((w) => w.length > 0);
}

/** LCS word-level diff rendered strictly as React text nodes (never HTML injection). */
function computeWordDiff(prevText: string, currText: string): DiffToken[] {
  const a = tokenizeWords(prevText);
  const b = tokenizeWords(currText);
  const n = a.length;
  const m = b.length;
  // Cap DP size to stay fast on long answers.
  if (n * m > 12_000) {
    return [
      { kind: "del", text: prevText },
      { kind: "add", text: currText },
    ];
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = dp[i];
      const nextRow = dp[i + 1];
      if (!row || !nextRow) continue;
      if (a[i]?.toLowerCase() === b[j]?.toLowerCase()) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const out: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const ai = a[i] ?? "";
    const bj = b[j] ?? "";
    if (ai.toLowerCase() === bj.toLowerCase()) {
      out.push({ kind: "same", text: bj });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      out.push({ kind: "del", text: ai });
      i += 1;
    } else {
      out.push({ kind: "add", text: bj });
      j += 1;
    }
  }
  while (i < n) {
    out.push({ kind: "del", text: a[i] ?? "" });
    i += 1;
  }
  while (j < m) {
    out.push({ kind: "add", text: b[j] ?? "" });
    j += 1;
  }
  return out;
}

export function AnswerDiffHighlighter({
  previous,
  current,
  label = "Changes since your previous answer",
}: AnswerDiffHighlighterProps): ReactElement {
  const tokens = computeWordDiff(previous, current);

  return (
    <details className="answer-diff">
      <summary className="answer-diff-summary">{label}</summary>
      <p className="answer-diff-body" aria-label={label}>
        {tokens.map((tok, idx) => {
          const space = idx > 0 ? " " : "";
          if (tok.kind === "add") {
            return <span key={idx}>{space}<ins className="diff-add">{tok.text}</ins></span>;
          }
          if (tok.kind === "del") {
            return <span key={idx}>{space}<del className="diff-del">{tok.text}</del></span>;
          }
          return <span key={idx}>{space}{tok.text}</span>;
        })}
      </p>
    </details>
  );
}
