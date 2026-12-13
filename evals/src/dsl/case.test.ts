/**
 * Non-model tests — what a workflow case records when its assertions pass or fail.
 * The tasks and record() are stubbed; nothing is written to results/.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "../runtime/run-claude.js";

const recorded: { label: string; data: Record<string, unknown> }[] = [];
let next: Partial<Result> = {};
let control: Partial<Result> = {};

vi.mock("../records/record.js", () => ({
  record: (label: string, data: Record<string, unknown>) => recorded.push({ label, data }),
}));
vi.mock("../tasks.js", () => ({
  skillTask: vi.fn(),
  agentTask: vi.fn(),
  workflowTask: async () => ({ ...base(), ...next }),
}));
vi.mock("../runtime/run-claude.js", () => ({ runClaude: async () => ({ ...base(), ...control }) }));
vi.mock("../logging/log.js", () => ({ logTrace: vi.fn(), logVerdict: vi.fn() }));

const base = (): Result =>
  ({ isError: false, text: "", subagents: [], skillsInvoked: [], filesRead: [], toolsUsed: [] }) as unknown as Result;

const { runWorkflowCase } = await import("./case.js");
const meta = { tier: "workflow" as const, fingerprint: "f" };

beforeEach(() => {
  recorded.length = 0;
  next = {};
  control = {};
});

describe("runWorkflowCase records a fail when the assertions fail", () => {
  it("dispatch", async () => {
    await expect(
      runWorkflowCase({ kind: "dispatch", name: "d", prompt: "p", expectSubagent: "reviewer" }, meta),
    ).rejects.toThrow();
    expect(recorded.map((r) => r.data.assertionsFailed)).toEqual([true]);
  });

  it("dispatch passes when the subagent ran", async () => {
    next = { subagents: ["reviewer"] };
    await runWorkflowCase({ kind: "dispatch", name: "d", prompt: "p", expectSubagent: "reviewer" }, meta);
    expect(recorded.map((r) => r.data.assertionsFailed)).toEqual([false]);
  });

  it("activation", async () => {
    await expect(
      runWorkflowCase({ kind: "activation", name: "a", prompt: "p", skill: "s", shouldActivate: true }, meta),
    ).rejects.toThrow();
    expect(recorded[0]?.data).toMatchObject({ assertionsFailed: true, indicativeMiss: false });
  });

  it("trace", async () => {
    await expect(
      runWorkflowCase({ kind: "trace", name: "t", prompt: "p", expectFilesRead: ["INSIGHTS.md"] }, meta),
    ).rejects.toThrow();
    expect(recorded.map((r) => r.data.assertionsFailed)).toEqual([true]);
  });

  it("contrast: each side fails on its own expectation", async () => {
    control = { filesRead: ["docs/README.md"] }; // treatment read nothing, control read the file
    await expect(
      runWorkflowCase({ kind: "contrast", name: "c", prompt: "p", expectFileRead: "README.md" }, meta),
    ).rejects.toThrow();
    expect(recorded.map((r) => [r.label, r.data.assertionsFailed])).toEqual([
      ["c [treatment]", true],
      ["c [control]", true],
    ]);
  });

  it("contrast passes when only the treatment read the file", async () => {
    next = { filesRead: ["README.md"] };
    await runWorkflowCase({ kind: "contrast", name: "c", prompt: "p", expectFileRead: "README.md" }, meta);
    expect(recorded.map((r) => r.data.assertionsFailed)).toEqual([false, false]);
  });
});

describe("an indicative activation miss", () => {
  it("does not fail the test, and is marked in the record", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await runWorkflowCase(
      { kind: "activation", name: "a", prompt: "p", skill: "s", shouldActivate: true, indicative: true },
      meta,
    );
    expect(recorded[0]?.data).toMatchObject({ assertionsFailed: false, indicativeMiss: true });
  });
});
