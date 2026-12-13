/**
 * Practices that code decides, not the judge: a pattern that must NOT appear in the TypeScript
 * code blocks of an answer. The result has the judge's shape, so scoring, logs and records see one list.
 */

import type { Verdict } from "./llm-judge.js";

export interface Forbidden {
  practice: string;
  pattern: RegExp;
}

type Result = Verdict["results"][number];

const FENCED_TS = /```(?:ts|tsx|typescript)\b[^\n]*\n([\s\S]*?)```/g;

/** The bodies of the fenced ts / tsx / typescript blocks; prose is never returned. */
export function tsCodeBlocks(text: string): string[] {
  return [...text.matchAll(FENCED_TS)].map((m) => m[1] ?? "");
}

/** Run each forbidden pattern on the code blocks only. No block at all fails every practice. */
export function codeCheck(text: string, forbidden: Forbidden[]): Result[] {
  const blocks = tsCodeBlocks(text);
  return forbidden.map(({ practice, pattern }) => {
    if (blocks.length === 0) return { practice, passed: false, evidence: "no fenced TypeScript code block in the answer" };
    // A copy without `g` / `y` keeps no lastIndex between blocks, calls or cases.
    const once = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
    for (const block of blocks) {
      const found = once.exec(block);
      if (found) return { practice, passed: false, evidence: found[0] };
    }
    return { practice, passed: true, evidence: "" };
  });
}

/** One verdict from the judge's results and the code's, scored over all of them. */
export function mergeVerdict(judge: Verdict | undefined, code: Result[]): Verdict | undefined {
  if (!judge && code.length === 0) return undefined;
  const results = [...(judge?.results ?? []), ...code];
  const passed = results.filter((r) => r.passed).length;
  return { results, passed, total: results.length, score: results.length ? passed / results.length : 0 };
}
