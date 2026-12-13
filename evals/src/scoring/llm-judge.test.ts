import { beforeEach, describe, expect, it, vi } from "vitest";
import { llmJudge } from "./llm-judge.js";

/** The judge's replies are stubbed: no session is started. */
const replies: string[] = [];
const prompts: string[] = [];
vi.mock("../runtime/dispatch.js", () => ({
  runContent: async (prompt: string) => {
    prompts.push(prompt);
    return { text: replies.shift() ?? "" };
  },
}));

const PRACTICES = ["Names the broken rule", "Quotes the import line"];
const reply = (...results: object[]) => JSON.stringify({ results });

beforeEach(() => {
  replies.length = 0;
  prompts.length = 0;
});

describe("llmJudge", () => {
  it("scores over the practices that were asked for, under their own text", async () => {
    replies.push(reply({ n: 2, practice: "reworded", passed: false, evidence: "" }, { n: 1, passed: true, evidence: "q" }));

    const verdict = await llmJudge("output", PRACTICES);

    expect(verdict).toMatchObject({ passed: 1, total: 2, score: 0.5 });
    expect(verdict.results.map((r) => [r.practice, r.passed])).toEqual([
      ["Names the broken rule", true],
      ["Quotes the import line", false],
    ]);
    expect(prompts).toHaveLength(1);
  });

  it("asks again when the judge leaves a practice out, instead of scoring 100%", async () => {
    replies.push(
      reply({ n: 1, passed: true, evidence: "q" }),
      reply({ n: 1, passed: true, evidence: "q" }, { n: 2, passed: false, evidence: "" }),
    );

    expect((await llmJudge("output", PRACTICES)).score).toBe(0.5);
    expect(prompts).toHaveLength(2);
  });

  it.each([
    ["a practice is still missing", reply({ n: 1, passed: true, evidence: "q" })],
    ["a practice is judged twice", reply({ n: 1, passed: true }, { n: 1, passed: true })],
    ["`passed` is not a boolean", reply({ n: 1, passed: "false" }, { n: 2, passed: "false" })],
    ["a result has no number", reply({ n: 1, passed: true }, { practice: PRACTICES[1], passed: true })],
    ["the reply is not JSON", "PASS, PASS"],
  ])("fails when after the retry %s", async (_name, text) => {
    replies.push(text, text);

    await expect(llmJudge("output", PRACTICES)).rejects.toThrow(/no complete verdict after retry/);
  });

  it("reads numbers written as strings, and JSON inside a fence", async () => {
    replies.push("```json\n" + reply({ n: "1", passed: true, evidence: "q" }, { n: "2", passed: true, evidence: "q" }) + "\n```\nDone.");

    expect((await llmJudge("output", PRACTICES)).score).toBe(1);
  });
});
