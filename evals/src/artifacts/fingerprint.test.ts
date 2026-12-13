/**
 * Non-model tests — the fingerprint of what a run measured. Temporary folders only.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artifactFingerprint } from "./fingerprint.js";

let root: string;
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

function layout(base: string) {
  root = base;
  put(".claude/skills/s1/SKILL.md", "skill text");
  put(".claude/skills/s1/references/a.md", "ref a");
  put(".claude/agents/a1.md", "---\ntools: Read\n---\nagent text");
  put("AGENTS.md", "root instructions");
  put("evals/skills/s1/s1.cases.ts", "cases");
  put("evals/skills/s1/fixtures/f.ts", "fixture");
  put("evals/agents/a1/a1.cases.ts", "cases");
  put("evals/workflow/w.cases.ts", "cases");
}

beforeEach(() => layout(mkdtempSync(join(tmpdir(), "fp-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("artifactFingerprint", () => {
  it("is a stable sha256", () => {
    const fp = artifactFingerprint("skills", "s1", root);
    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    expect(artifactFingerprint("skills", "s1", root)).toBe(fp);
  });

  it("does not depend on the checkout path", () => {
    const other = mkdtempSync(join(tmpdir(), "fp-other-"));
    const first = artifactFingerprint("agents", "a1", root);
    layout(other);
    expect(artifactFingerprint("agents", "a1", other)).toBe(first);
    rmSync(other, { recursive: true, force: true });
  });

  it.each([
    ["skills", "s1", ".claude/skills/s1/SKILL.md"],
    ["skills", "s1", ".claude/skills/s1/references/a.md"],
    ["skills", "s1", "evals/skills/s1/s1.cases.ts"],
    ["skills", "s1", "evals/skills/s1/fixtures/f.ts"],
    ["agents", "a1", ".claude/agents/a1.md"],
    ["agents", "a1", "evals/agents/a1/a1.cases.ts"],
    ["workflow", "w", "AGENTS.md"],
    ["workflow", "w", "evals/workflow/w.cases.ts"],
  ] as const)("%s/%s changes when %s changes", (tier, artifact, file) => {
    const before = artifactFingerprint(tier, artifact, root);
    put(file, "edited");
    expect(artifactFingerprint(tier, artifact, root)).not.toBe(before);
  });

  it("changes when a case file is renamed or added", () => {
    const before = artifactFingerprint("skills", "s1", root);
    put("evals/skills/s1/fixtures/g.ts", "fixture"); // same bytes as f.ts under another name
    const added = artifactFingerprint("skills", "s1", root);
    expect(added).not.toBe(before);

    const a = mkdtempSync(join(tmpdir(), "fp-a-"));
    const b = mkdtempSync(join(tmpdir(), "fp-b-"));
    layout(a);
    const one = artifactFingerprint("skills", "s1", a);
    layout(b);
    writeFileSync(join(b, "evals/skills/s1/fixtures/renamed.ts"), "fixture");
    rmSync(join(b, "evals/skills/s1/fixtures/f.ts"));
    expect(artifactFingerprint("skills", "s1", b)).not.toBe(one);
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  });

  it("does not let content move across a file boundary", () => {
    put("evals/skills/s1/x", "ab");
    put("evals/skills/s1/y", "c");
    const first = artifactFingerprint("skills", "s1", root);
    put("evals/skills/s1/x", "a");
    put("evals/skills/s1/y", "bc");
    expect(artifactFingerprint("skills", "s1", root)).not.toBe(first);
  });

  it("ignores OS junk files", () => {
    const before = artifactFingerprint("skills", "s1", root);
    put("evals/skills/s1/.DS_Store", "junk");
    put("evals/skills/s1/fixtures/._f.ts", "junk");
    put("evals/skills/s1/Thumbs.db", "junk");
    expect(artifactFingerprint("skills", "s1", root)).toBe(before);
  });

  it("is not affected by another artifact's case files", () => {
    const before = artifactFingerprint("skills", "s1", root);
    put("evals/agents/a1/a1.cases.ts", "edited");
    expect(artifactFingerprint("skills", "s1", root)).toBe(before);
  });
});
