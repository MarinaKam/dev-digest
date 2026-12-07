import { describe, it, expect } from "vitest";
import brief from "../../messages/en/brief.json";

/** Every dotted key path that holds a string. */
function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return [prefix];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

const OLD_KEYS = [
  "block.intent", "block.blast", "block.risks", "block.history", "noRisks", "noHistory",
  "overlap", "unavailable", "unavailableHint", "why.title", "why.blame", "why.noHistory",
  "why.noCommits",
];

const NEW_KEYS = [
  "block.label", "generate", "generating", "refresh", "riskAreas", "noRiskAreas",
  "focus.title", "focus.count", "focus.empty", "focus.open", "stale",
  "missing.intent", "missing.blast", "missing.specs", "missing.linkedIssue",
  "fileNotInDiff", "lineOutsideNote",
  "error.llm_unavailable", "error.llm_failed", "error.brief_invalid_output",
  "error.pr_files_unavailable", "error.unknown", "error.notRefreshed", "error.rateLimited", "error.requestFailed",
];

describe("brief messages", () => {
  it("existing keys kept, new keys present", () => {
    const paths = keyPaths(brief);
    for (const key of [...OLD_KEYS, ...NEW_KEYS]) expect(paths).toContain(key);
  });

  it("has an error text for every BriefErrorCode", () => {
    for (const code of ["llm_unavailable", "llm_failed", "brief_invalid_output", "pr_files_unavailable"]) {
      expect(keyPaths(brief)).toContain(`error.${code}`);
    }
  });

  it("keeps the spec's wording of the fixed texts", () => {
    expect(brief.block.label).toBe("PR Brief");
    expect(brief.generate).toBe("Generate brief");
    expect(brief.riskAreas).toBe("Risk areas");
    expect(brief.focus.title).toBe("Review focus — read these first");
    expect(brief.focus.empty).toBe("No focus items.");
    expect(brief.missing.intent).toBe("Generated without Intent: none stored for this PR");
    expect(brief.error.notRefreshed).toBe("Not refreshed — showing the previous brief");
  });
});
