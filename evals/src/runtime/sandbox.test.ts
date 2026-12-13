import { describe, it, expect, vi } from "vitest";

/** S5 (plans/18-security-fixes.md) — the model under test runs read-only and without secrets. */

const captured: { options?: Record<string, unknown> } = {};
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: ({ options }: { options: Record<string, unknown> }) => {
    captured.options = options;
    return (async function* () {
      yield { type: "result", subtype: "success", result: "ok", num_turns: 1, duration_ms: 1, usage: {} };
    })();
  },
}));

describe("runClaude sandbox options", () => {
  it("never uses bypassPermissions and always disallows mutating tools", async () => {
    const { runClaude } = await import("./run-claude.js");
    await runClaude("hi", { allowedTools: ["Read"] });
    expect(captured.options?.permissionMode).toBe("dontAsk");
    expect(captured.options?.disallowedTools).toEqual(
      expect.arrayContaining(["Bash", "Write", "Edit", "NotebookEdit", "Read(~/.devdigest/**)", "Read(//**/.env)"]),
    );
    expect(captured.options?.allowedTools).toEqual(["Read"]);
  });
});

describe("DENIED_READS (expected answers)", () => {
  it("denies evals/ and the Skill Creator material by an absolute path, and leaves SKILL.md readable", async () => {
    const { DENIED_READS } = await import("../config.js");
    const { REPO_ROOT } = await import("../artifacts/paths.js");
    // `//` + an absolute path starts at the file system root, whatever the session's folder is.
    expect(DENIED_READS).toEqual(
      expect.arrayContaining([
        `Read(/${REPO_ROOT}/evals/**)`,
        `Read(/${REPO_ROOT}/.claude/skills/*/evals/**)`,
        `Read(/${REPO_ROOT}/.claude/skills/*-workspace/**)`,
      ]),
    );
    expect(DENIED_READS.every((rule) => rule.startsWith("Read(") && !rule.includes("///"))).toBe(true);
    expect(DENIED_READS.some((rule) => /skills\/\*\/(\*\*|SKILL|references)/.test(rule))).toBe(false);
  });

  it("is passed to a session as disallowedTools", async () => {
    const { runClaude } = await import("./run-claude.js");
    const { REPO_ROOT } = await import("../artifacts/paths.js");
    await runClaude("hi", { allowedTools: ["Read"] });
    expect(captured.options?.disallowedTools).toEqual(expect.arrayContaining([`Read(/${REPO_ROOT}/evals/**)`]));
  });
});

describe("scrubSecrets", () => {
  it("drops credentials but keeps the SDK's own auth and ordinary vars", async () => {
    const { scrubSecrets } = await import("./env.js");
    const env = scrubSecrets({
      PATH: "/bin",
      HOME: "/home/x",
      OPENROUTER_API_KEY: "sk-or",
      GITHUB_TOKEN: "ghp",
      OPENAI_API_KEY: "sk",
      DB_PASSWORD: "pw",
      CLAUDE_CODE_OAUTH_TOKEN: "oauth",
      ANTHROPIC_API_KEY: "ak",
    });
    expect(env).toEqual({
      PATH: "/bin",
      HOME: "/home/x",
      CLAUDE_CODE_OAUTH_TOKEN: "oauth",
      ANTHROPIC_API_KEY: "ak",
    });
  });
});
