/**
 * Non-model tests — writing the log and checking it. Every test works in a temporary git
 * repository; nothing touches the real results/ or logs/.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artifactFingerprint, datasetHash } from "../artifacts/fingerprint.js";
import { CheckError, checkLogs, discoverArtifacts, renderCheck, staleArtifacts, writeLogs, type ListCases } from "./check.js";
import { buildLog, serializeLog } from "./log.js";

let root: string;
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });

const listCases: ListCases = () =>
  new Map([
    ["skills/s1", ["case A", "case B"]],
    ["agents/a1", ["case A"]],
    ["workflow/w", ["case W"]],
  ]);

const rec = (tier: string, artifact: string, label: string, outcome = true) => ({
  run_id: "20261212T100000",
  config: "candidate",
  tier,
  artifact,
  model: "m",
  judge_model: "j",
  fingerprint: artifactFingerprint(tier as "skills", artifact, root),
  label,
  outcome,
  practices: [{ practice: "p1", passed: outcome, evidence: "" }],
});

const expectLog = (records: unknown[]) => {
  const log = buildLog(records, {
    tier: "skills",
    artifact: "s1",
    fingerprint: artifactFingerprint("skills", "s1", root),
    dataset: datasetHash("skills", "s1", root),
  });
  if (!log) throw new Error("expected a log");
  return log;
};

/** A full, current log for skill s1 with `passed` of 5 runs passing. */
const putSkillLog = (passed = 5, labels = ["case A", "case B"]) => {
  const records = labels.flatMap((label) => Array.from({ length: 5 }, (_, i) => rec("skills", "s1", label, i < passed)));
  put("evals/logs/skills/s1.json", serializeLog(expectLog(records)));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "log-check-"));
  put(".claude/skills/s1/SKILL.md", "skill");
  put(".claude/agents/a1.md", "agent");
  put("AGENTS.md", "root");
  put("evals/skills/s1/s1.eval.ts", "");
  put("evals/skills/s1/s1.cases.ts", "cases");
  put("evals/agents/a1/a1.eval.ts", "");
  put("evals/workflow/w.eval.ts", "");
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  git("add", ".");
  git("commit", "-q", "-m", "base");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const check = (base?: string) => checkLogs({ repoRoot: root, base, listCases });
const levels = (r: ReturnType<typeof check>, artifact: string) =>
  r.findings.filter((f) => f.artifact === artifact).map((f) => f.level);

describe("discoverArtifacts", () => {
  it("finds skill and agent folders and workflow eval files", () => {
    expect(discoverArtifacts(root).map((a) => `${a.tier}/${a.artifact}`)).toEqual(["agents/a1", "skills/s1", "workflow/w"]);
  });
});

describe("checkLogs with --base", () => {
  it("passes a changed artifact whose log is fresh, and prints old versus new", () => {
    putSkillLog(5);
    git("add", ".");
    git("commit", "-q", "-m", "log");
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(4); // new run of the new version
    const r = check("main");
    expect(new Set(levels(r, "skills/s1"))).toEqual(new Set(["warning"])); // drops of 2 cases and 2 practices, no error
    expect(r.exitCode).toBe(0);
    const { text, markdown } = renderCheck(r);
    expect(text).toContain("100% (5/5) -> 80% (4/5)");
    expect(markdown).toContain("| 100% (5/5) | 80% (4/5) | drop |");
  });

  it("fails a changed skill with a stale log and names the commands", () => {
    putSkillLog(5);
    put(".claude/skills/s1/SKILL.md", "skill v2");
    const r = check("main");
    expect(r.exitCode).toBe(1);
    const message = r.findings.find((f) => f.level === "error")?.message;
    expect(message).toContain("pnpm exec vitest run skills/s1/s1.eval.ts");
    expect(message).toContain("pnpm eval:log");
    expect(message).toContain("evals/logs/skills/s1.json");
  });

  it("fails a changed case file with no log at all", () => {
    put("evals/skills/s1/s1.cases.ts", "more cases");
    const r = check("main");
    expect(r.exitCode).toBe(1);
    expect(r.findings.find((f) => f.artifact === "skills/s1")?.message).toContain("no log");
  });

  it("fails a changed agent with no log, and a new untracked case file counts as a change", () => {
    put("evals/agents/a1/new.cases.ts", "x");
    expect(levels(check("main"), "agents/a1")).toEqual(["error"]);
  });

  it("fails a changed artifact whose log lacks a defined case", () => {
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(5, ["case A"]);
    const r = check("main");
    expect(r.exitCode).toBe(1);
    expect(r.findings.find((f) => f.level === "error")?.message).toContain("case B");
  });

  it("only warns for an artifact unchanged since the base", () => {
    const r = check("main");
    expect(r.exitCode).toBe(0);
    expect(levels(r, "skills/s1")).toEqual(["warning"]);
    expect(levels(r, "agents/a1")).toEqual(["warning"]);
  });

  it("only warns for the workflow, even when AGENTS.md changed", () => {
    put("AGENTS.md", "root v2");
    const r = check("main");
    expect(r.exitCode).toBe(0);
    expect(levels(r, "workflow/w")).toEqual(["warning"]);
  });

  it("shows a failed case of a fresh log without failing", () => {
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(0);
    const r = check("main");
    expect(r.exitCode).toBe(0);
    expect(renderCheck(r).text).toContain("failed in the new log: case A (0/5); case B (0/5)");
  });

  it("is an error, not a crash, for a malformed log", () => {
    put("evals/logs/skills/s1.json", "{ not json");
    const r = check("main");
    expect(r.exitCode).toBe(1);
    expect(r.findings.find((f) => f.level === "error")?.message).toContain("malformed");
  });

  it("is an error for an unknown base ref", () => {
    expect(() => check("no-such-ref")).toThrow(CheckError);
    expect(() => check("no-such-ref")).toThrow(/unknown base ref/);
  });

  it("refuses a ref that starts with a dash", () => {
    expect(() => check("--output=/tmp/x")).toThrow(/must not start with '-'/);
  });
});

describe("checkLogs without --base", () => {
  it("makes a stale or missing log a warning only", () => {
    put(".claude/skills/s1/SKILL.md", "skill v2");
    const r = check();
    expect(r.exitCode).toBe(0);
    expect(levels(r, "skills/s1")).toEqual(["warning"]);
  });

  it("still reports a malformed log as an error", () => {
    put("evals/logs/agents/a1.json", "[]");
    expect(check().exitCode).toBe(1);
  });
});

describe("writeLogs", () => {
  it("writes nothing for an artifact without a current record, and says so", () => {
    const old = { ...rec("skills", "s1", "case A"), fingerprint: "0".repeat(64) };
    const r = writeLogs({ repoRoot: root, records: [old], listCases });
    expect(r.written).toEqual([]);
    expect(r.skipped.some((s) => s.startsWith("skills/s1: no record"))).toBe(true);
    expect(existsSync(join(root, "evals/logs"))).toBe(false);
  });

  it("writes one file per artifact with a current record", () => {
    const r = writeLogs({
      repoRoot: root,
      records: [rec("skills", "s1", "case A"), rec("skills", "s1", "case B")],
      listCases,
    });
    expect(r.written).toEqual(["evals/logs/skills/s1.json"]);
    const text = readFileSync(join(root, "evals/logs/skills/s1.json"), "utf8");
    expect(text.endsWith("\n")).toBe(true);
    expect(text).not.toContain(root);
  });

  it("refuses an incomplete run: a defined case has no record", () => {
    const r = writeLogs({ repoRoot: root, records: [rec("skills", "s1", "case A")], listCases });
    expect(r.written).toEqual([]);
    expect(r.failed).toBe(true);
    expect(r.skipped.find((s) => s.startsWith("skills/s1"))).toContain("case B");
  });

  it("takes the workflow artifact name from the record", () => {
    const wf = { ...rec("workflow", "w", "case W"), fingerprint: artifactFingerprint("workflow", "w", root) };
    expect(writeLogs({ repoRoot: root, records: [wf], listCases }).written).toEqual(["evals/logs/workflow/w.json"]);
  });
});

describe("staleArtifacts (what --stale prints)", () => {
  const stale = (cases: ListCases = listCases) => staleArtifacts({ repoRoot: root, listCases: cases });
  const putAgentLog = () => {
    const records = [rec("agents", "a1", "case A")];
    const log = buildLog(records, {
      tier: "agents",
      artifact: "a1",
      fingerprint: artifactFingerprint("agents", "a1", root),
      dataset: datasetHash("agents", "a1", root),
    });
    if (!log) throw new Error("expected a log");
    put("evals/logs/agents/a1.json", serializeLog(log));
  };

  it("leaves out an artifact with a fresh log, and never lists the workflow", () => {
    putSkillLog(5);
    expect(stale()).toMatchObject({ skills: [], agents: ["a1"] });
    expect(stale().fresh).toEqual([{ tier: "skills", artifact: "s1", cases: 2, cases_passed: 2 }]);
    putAgentLog();
    expect(stale()).toMatchObject({ skills: [], agents: [] });
  });

  it("lists an artifact whose log is of an older version", () => {
    putSkillLog(5);
    put(".claude/skills/s1/SKILL.md", "skill v2");
    expect(stale().skills).toEqual(["s1"]);
  });

  it("lists an artifact with no log", () => {
    expect(stale()).toMatchObject({ skills: ["s1"], agents: ["a1"] });
  });

  it("lists an artifact with a malformed log", () => {
    put("evals/logs/skills/s1.json", "{ not json");
    expect(stale().skills).toEqual(["s1"]);
  });

  it("lists an artifact whose log lacks a defined case", () => {
    putSkillLog(5, ["case A"]);
    expect(stale().skills).toEqual(["s1"]);
  });

  it("lists an artifact whose case list is empty or unknown, even with a current log", () => {
    putSkillLog(5);
    expect(stale(() => new Map([["skills/s1", []]])).skills).toEqual(["s1"]);
    expect(stale(() => new Map()).skills).toEqual(["s1"]);
  });

  it("makes --check report an empty case list as a problem, not a pass", () => {
    putSkillLog(5);
    const r = checkLogs({ repoRoot: root, listCases: () => new Map() });
    expect(r.findings.find((f) => f.artifact === "skills/s1")?.message).toContain("no defined cases");
  });
});

describe("dataset and comparability", () => {
  const baseSkillLog = (over: Record<string, unknown> = {}) => {
    const log = { ...expectLog([rec("skills", "s1", "case A"), rec("skills", "s1", "case B")]), ...over };
    put("evals/logs/skills/s1.json", serializeLog(log as ReturnType<typeof expectLog>));
  };
  const commitLog = (over: Record<string, unknown> = {}) => {
    baseSkillLog(over);
    git("add", ".");
    git("commit", "-q", "-m", "log");
  };

  it("writes a dataset hash that follows the case files only", () => {
    const first = datasetHash("skills", "s1", root);
    put(".claude/skills/s1/SKILL.md", "skill v2");
    expect(datasetHash("skills", "s1", root)).toBe(first);
    put("evals/skills/s1/s1.cases.ts", "more cases");
    expect(datasetHash("skills", "s1", root)).not.toBe(first);
    expect(expectLog([rec("skills", "s1", "case A")]).dataset).toBe(datasetHash("skills", "s1", root));
  });

  it("marks a drop when dataset and models are the same", () => {
    commitLog();
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(3);
    const r = check("main");
    expect(r.tables[0].notOneSeries).toBeUndefined();
    expect(r.tables[0].rows.some((x) => x.drop)).toBe(true);
  });

  it("says not one series, and marks no drop, when the dataset differs", () => {
    commitLog({ dataset: "0".repeat(64) });
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(0);
    const r = check("main");
    expect(r.tables[0].notOneSeries).toContain("dataset differs");
    expect(r.tables[0].rows.some((x) => x.drop)).toBe(false);
    const { text, markdown } = renderCheck(r);
    expect(text).toContain("NOT ONE SERIES: the dataset differs");
    expect(markdown).toContain("**Not one series:** the dataset differs");
  });

  it("names the model and the judge model when they differ", () => {
    commitLog({ model: "other", judge_model: "other-judge" });
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(5);
    const r = check("main");
    expect(r.tables[0].notOneSeries).toContain("model and judge model differ");
  });

  it("treats an old-schema log at the base as not comparable, without a crash", () => {
    const { dataset: _dropped, ...rest } = expectLog([rec("skills", "s1", "case A"), rec("skills", "s1", "case B")]);
    put("evals/logs/skills/s1.json", `${JSON.stringify({ ...rest, schema: 1 })}\n`);
    git("add", ".");
    git("commit", "-q", "-m", "old log");
    put(".claude/skills/s1/SKILL.md", "skill v2");
    putSkillLog(5);
    const r = check("main");
    expect(r.exitCode).toBe(0);
    expect(r.tables[0].hadOld).toBe(false);
    expect(r.tables[0].notOneSeries).toContain("not comparable");
  });

  it("treats an old-schema log in the working tree as stale: a warning for the workflow, never an error there", () => {
    put("evals/logs/workflow/w.json", `${JSON.stringify({ schema: 1, tier: "workflow", artifact: "w" })}\n`);
    const r = check("main");
    const f = r.findings.find((x) => x.artifact === "workflow/w");
    expect(f?.level).toBe("warning");
    expect(f?.message).toContain("older log schema");
    expect(r.exitCode).toBe(0);
    expect(staleArtifacts({ repoRoot: root, listCases }).skills).toEqual(["s1"]);
  });
});
