/**
 * Non-model tests — building, parsing and comparing the committed log.
 */

import { describe, expect, it } from "vitest";
import { buildLog, compareLogs, seriesDifferences, missingCases, parseLog, parseRecordLines, serializeLog } from "./log.js";

const target = { tier: "skills" as const, artifact: "s1", fingerprint: "f".repeat(64), dataset: "a".repeat(64) };

const rec = (over: Record<string, unknown> = {}) => ({
  run_id: "20261212T100000",
  config: "candidate",
  tier: "skills",
  artifact: "s1",
  model: "m1",
  judge_model: "j1",
  fingerprint: target.fingerprint,
  label: "case A",
  outcome: true,
  practices: [{ practice: "p1", passed: true, evidence: "SECRET MODEL QUOTE" }],
  nodeid: "/Users/someone/repo/evals/skills/s1/s1.eval.ts > skill:s1 > case A",
  output_file: "outputs/x/case-a.md",
  ...over,
});

/** buildLog for a case where a log is expected. */
function built(records: unknown[], t = target): ReturnType<typeof buildLog> & object {
  const log = buildLog(records, t);
  if (!log) throw new Error("expected a log");
  return log;
}

describe("buildLog", () => {
  it("counts runs, passes and practices per case", () => {
    const log = built(
      [rec(), rec({ outcome: false, practices: [{ practice: "p1", passed: false, evidence: "" }] }), rec({ indicative_miss: true })],
      target,
    );
    expect(log?.cases["case A"]).toEqual({
      runs: 3,
      passed: 2,
      indicative_misses: 1,
      practices: { p1: { passed: 2, total: 3 } },
    });
    expect(log).toMatchObject({ tier: "skills", artifact: "s1", model: "m1", judge_model: "j1", last_run: "2026-12-12" });
  });

  it("ignores the baseline config", () => {
    expect(buildLog([rec({ config: "baseline" })], target)).toBeUndefined();
  });

  it("ignores a record of another fingerprint (stale)", () => {
    expect(buildLog([rec({ fingerprint: "e".repeat(64) })], target)).toBeUndefined();
  });

  it("ignores old records without the new fields, never guessing", () => {
    const old = { run_id: "20261201T000000", config: "candidate", label: "case A", outcome: true, practices: [] };
    expect(buildLog([old, { ...old, nodeid: "skill:s1" }], target)).toBeUndefined();
  });

  it("ignores records of another artifact or tier", () => {
    expect(buildLog([rec({ artifact: "s2" }), rec({ tier: "agents" })], target)).toBeUndefined();
  });

  it("does not mix models: the latest model pair wins", () => {
    const log = built(
      [
        rec({ run_id: "20261210T100000", model: "old-model" }),
        rec({ run_id: "20261211T100000", model: "new-model", outcome: false }),
        rec({ run_id: "20261211T100001", model: "new-model", outcome: false }),
      ],
      target,
    );
    expect(log?.model).toBe("new-model");
    expect(log?.cases["case A"]).toMatchObject({ runs: 2, passed: 0 });
  });

  it("puts no model output, evidence, path or user name into the log", () => {
    const text = serializeLog(built([rec()], target));
    for (const leak of ["SECRET MODEL QUOTE", "/Users/", "someone", "outputs/", "nodeid", "evidence"]) {
      expect(text).not.toContain(leak);
    }
  });

  it("is the same whatever the order of the records", () => {
    const a = rec({ label: "b case" });
    const b = rec({ label: "a case" });
    expect(serializeLog(built([a, b], target))).toBe(serializeLog(built([b, a], target)));
  });

  it("serializes with a trailing newline and a fixed key order", () => {
    const text = serializeLog(built([rec()], target));
    expect(text.endsWith("}\n")).toBe(true);
    expect(Object.keys(JSON.parse(text))).toEqual(["schema", "tier", "artifact", "fingerprint", "dataset", "model", "judge_model", "last_run", "cases"]);
  });
});

describe("parseRecordLines", () => {
  it("skips a half-written line", () => {
    expect(parseRecordLines('{"a":1}\n{"b":\n\n{"c":3}\n')).toEqual([{ a: 1 }, { c: 3 }]);
  });
});

describe("parseLog", () => {
  const good = serializeLog(built([rec()], target));

  it("round-trips", () => {
    expect(parseLog(good).ok).toBe(true);
  });

  it.each([
    ["not JSON", "{nope"],
    ["a wrong schema", JSON.stringify({ schema: 3 })],
    ["an extra key", good.replace('"schema": 2,', '"schema": 2, "output": "x",')],
    ["a negative count", good.replace('"runs": 1', '"runs": -1')],
  ])("reports %s as an error", (_name, text) => {
    const parsed = parseLog(text);
    expect(parsed.ok).toBe(false);
  });
});

describe("missingCases", () => {
  const log = built([rec(), rec({ label: "c [treatment]" }), rec({ label: "c [control]" })], target);

  it("finds a defined case that the log lacks", () => {
    expect(missingCases(log, ["case A", "case B"])).toEqual(["case B"]);
  });

  it("counts a contrast case as covered by its two sides", () => {
    expect(missingCases(log, ["c"])).toEqual([]);
  });
});

describe("compareLogs", () => {
  const mk = (passed: number, p: number) =>
    built(
      Array.from({ length: 5 }, (_, i) =>
        rec({ outcome: i < passed, practices: [{ practice: "p1", passed: i < p, evidence: "" }] }),
      ),
      target,
    );

  it("flags a drop in a case and in a practice, not a gain", () => {
    const rows = compareLogs(mk(5, 5), mk(3, 4));
    expect(rows.map((r) => [r.kind, r.drop])).toEqual([["case", true], ["practice", true]]);
    expect(compareLogs(mk(3, 3), mk(5, 5)).some((r) => r.drop)).toBe(false);
  });

  it("marks no drop and names the difference when the series differ", () => {
    const old = { ...mk(5, 5), dataset: "b".repeat(64) };
    expect(seriesDifferences(old, mk(3, 4))).toEqual(["dataset"]);
    expect(compareLogs(old, mk(3, 4)).some((r) => r.drop)).toBe(false);
    expect(seriesDifferences({ ...mk(5, 5), model: "x", judge_model: "y" }, mk(5, 5))).toEqual(["model", "judge model"]);
  });

  it("an old-schema log is reported as such by parseLog", () => {
    const r = parseLog(JSON.stringify({ schema: 1 }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.oldSchema).toBe(true);
    expect(parseLog(JSON.stringify({ schema: 2 }))).toMatchObject({ ok: false });
  });

  it("without an old log there is nothing to drop from", () => {
    const rows = compareLogs(undefined, mk(5, 5));
    expect(rows.every((r) => !r.drop && r.old === undefined)).toBe(true);
  });
});
