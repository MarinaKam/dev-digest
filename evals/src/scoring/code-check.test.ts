import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTRACT_COMMENTS_PATTERN } from "../../skills/unit-testing/contract-comments.js";
import { codeCheck, mergeVerdict } from "./code-check.js";

const fence = (code: string, lang = "ts") => `\`\`\`${lang}\n${code}\n\`\`\``;
const forbid = (pattern: RegExp) => [{ practice: "no TODO", pattern }];

describe("codeCheck", () => {
  it("fails with the first matching text as evidence", () => {
    const [r] = codeCheck(fence("a();\n// TODO one\n// TODO two"), forbid(/TODO \w+/));
    expect(r).toEqual({ practice: "no TODO", passed: false, evidence: "TODO one" });
  });

  it("passes when nothing matches", () => {
    expect(codeCheck(fence("a();"), forbid(/TODO/))[0]?.passed).toBe(true);
  });

  it("ignores prose and blocks of other languages", () => {
    const text = `TODO in prose\n${fence("TODO", "python")}\n${fence("ok();")}`;
    expect(codeCheck(text, forbid(/TODO/))[0]?.passed).toBe(true);
  });

  it("checks every block and accepts ts, tsx and typescript", () => {
    for (const lang of ["ts", "tsx", "typescript"]) {
      const text = `${fence("ok();")}\n${fence("TODO", lang)}`;
      expect(codeCheck(text, forbid(/TODO/))[0]?.passed, lang).toBe(false);
    }
  });

  it("fails every practice when there is no ts code block", () => {
    const [r] = codeCheck("TODO\n" + fence("x", "python"), forbid(/never/));
    expect(r?.passed).toBe(false);
    expect(r?.evidence).toMatch(/no fenced TypeScript code block/);
  });

  it("is not fooled by the lastIndex of a g regex", () => {
    const pattern = /TODO/g;
    const text = fence("TODO");
    expect(codeCheck(text, forbid(pattern))[0]?.passed).toBe(false);
    expect(codeCheck(text, forbid(pattern))[0]?.passed).toBe(false);
    expect(pattern.lastIndex).toBe(0);
  });
});

describe("mergeVerdict", () => {
  it("counts judge and code results in one score", () => {
    const judge = { results: [{ practice: "a", passed: true, evidence: "" }], passed: 1, total: 1, score: 1 };
    const code = [{ practice: "b", passed: false, evidence: "x" }];
    expect(mergeVerdict(judge, code)).toMatchObject({ passed: 1, total: 2, score: 0.5 });
    expect(mergeVerdict(undefined, code)).toMatchObject({ passed: 0, total: 1, score: 0 });
    expect(mergeVerdict(undefined, [])).toBeUndefined();
  });
});

const EVALS = join(import.meta.dirname, "../../../.claude/skills/unit-testing/evals");
const samples = readFileSync(join(EVALS, "_samples/contract-comments.txt"), "utf8")
  .split(/^\/\/\/\/ (good|bad): (.+)\n/m)
  .slice(1);

describe("unit-testing contract-comments pattern", () => {
  it("reads the samples", () => {
    expect(samples.length).toBeGreaterThanOrEqual(6);
  });

  for (let i = 0; i < samples.length; i += 3) {
    const [kind, name, code] = [samples[i], samples[i + 1], samples[i + 2] ?? ""];
    it(`${kind}: ${name}`, () => {
      const [r] = codeCheck(fence(code), forbid(CONTRACT_COMMENTS_PATTERN));
      expect(r?.passed).toBe(kind === "good");
    });
  }

  it("equals the pattern of every grader file", () => {
    const graders = readdirSync(EVALS, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
      .flatMap((d) => readdirSync(join(EVALS, d.name, "graders")).map((f) => join(EVALS, d.name, "graders", f)))
      .filter((f) => f.endsWith("contract-comments.md"));
    expect(graders.length).toBe(5);
    for (const file of graders) {
      const head = readFileSync(file, "utf8").split("---")[1] ?? "";
      // Compare as regexes: a literal escapes `/` in its source, a YAML string does not.
      const pattern = new RegExp(head.match(/^pattern: '(.*)'$/m)?.[1] ?? "(missing)");
      expect(pattern.source, file).toBe(CONTRACT_COMMENTS_PATTERN.source);
      expect(head.match(/^flags: (.*)$/m)?.[1], file).toBe(CONTRACT_COMMENTS_PATTERN.flags);
    }
  });
});
