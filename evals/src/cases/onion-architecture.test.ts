import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cases } from "../../skills/onion-architecture/onion-architecture.cases.js";
import { patternMatch } from "../scoring/pattern-match.js";

const source = readFileSync(new URL("../../skills/onion-architecture/onion-architecture.cases.ts", import.meta.url), "utf8");

const line = (n: number, allowed: boolean) => `${n}: ${allowed ? "ALLOWED" : "NOT ALLOWED"} - because.`;
const answer = (verdicts: boolean[]) => verdicts.map((v, i) => line(i + 1, v)).join("\n");

// The verdicts the skill decides, per case, in the order of the cases file.
const expected: Record<number, boolean[]> = {
  0: [true, false, true, false],
  1: [true, false, false, true],
  2: [true, true, false, true],
};

describe("onion-architecture cases", () => {
  it("has four cases, each at threshold 1.0", () => {
    expect(cases).toHaveLength(4);
    for (const c of cases) expect(c.threshold, c.name).toBe(1.0);
  });

  it("has practices on one case only, the quality case", () => {
    const withPractices = cases.filter((c) => c.practices?.length);
    expect(withPractices).toHaveLength(1);
    expect(withPractices[0]?.kind).toBe("quality");
    for (const c of cases.slice(0, 3)) expect(c.practices, c.name).toBeUndefined();
  });

  it("names a commit in a comment above every case", () => {
    const comments = source.match(/^ {2}\/\/ From commits? .*(150392ac|2c1854c2)/gm) ?? [];
    expect(comments).toHaveLength(cases.length);
  });

  it("never names the rule in a prompt", () => {
    for (const c of cases) expect(c.prompt, c.name).not.toMatch(/onion|rule \d|owns only|dependency direction/i);
  });

  for (const [index, verdicts] of Object.entries(expected)) {
    const n = Number(index);

    it(`case ${n + 1}: the correct answer passes patternMatch`, () => {
      const grounding = cases[n]?.grounding ?? [];
      expect(grounding).toHaveLength(4);
      expect(patternMatch(answer(verdicts), grounding)).toBe(1);
    });

    it(`case ${n + 1}: one wrong verdict fails patternMatch`, () => {
      const grounding = cases[n]?.grounding ?? [];
      for (let i = 0; i < verdicts.length; i++) {
        const wrong = verdicts.map((v, j) => (j === i ? !v : v));
        expect(patternMatch(answer(wrong), grounding), `verdict ${i + 1}`).toBeLessThan(1);
      }
    });
  }

  it("case 4: the verdict line passes for the owner and fails for the other repository", () => {
    const grounding = cases[3]?.grounding ?? [];
    expect(patternMatch("Pull request write: pulls repository", grounding)).toBe(1);
    expect(patternMatch("Pull request write: reviews repository", grounding)).toBe(0);
    expect(cases[3]?.practices).toHaveLength(2);
  });
});
