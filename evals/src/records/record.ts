/**
 * Persist one eval run. Every case — passing OR failing — leaves a durable record: the verdict
 * with its per-practice evidence, the grounding result, resource metrics, the trace, git
 * provenance, and the configuration it ran under. The full model output is written alongside so
 * it can be re-read (or re-judged) later instead of being thrown away.
 *
 * `results/` is gitignored and append-only — deleting it is always safe.
 */

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect } from "vitest";
import { EVAL_CONFIG, EVAL_JUDGE_MODEL, EVAL_MODEL } from "../config.js";
import type { Tier } from "../artifacts/fingerprint.js";
import { RESULTS_DIR } from "../artifacts/paths.js";
import { gitInfo } from "../git.js";
import type { Result } from "../runtime/run-claude.js";
import type { Verdict } from "../scoring/llm-judge.js";

const RECORDS = join(RESULTS_DIR, "records.jsonl");
const OUTPUTS = join(RESULTS_DIR, "outputs");

// One id per process (per vitest run), same format as the trend reporter.
const RUN_ID = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
const { sha: GIT_SHA, dirty: DIRTY } = gitInfo();

const slugify = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "case";

/** Which artifact a run measured and the fingerprint taken when the run started (see fingerprint.ts). */
export interface RecordMeta {
  tier: Tier;
  /** Folder name; omitted for workflow, where it is the eval file's base name. */
  artifact?: string;
  fingerprint: string;
}

export interface RecordData {
  result: Result;
  verdict?: Verdict;
  /** The judge was asked and gave no usable verdict. */
  judgeFailed?: boolean;
  grounded?: number;
  threshold?: number;
  extra?: Record<string, unknown>;
  /** A workflow case whose assertions failed (the run itself may have succeeded). */
  assertionsFailed?: boolean;
  /** An indicative activation miss: the case passes, the log shows the miss. */
  indicativeMiss?: boolean;
  meta?: RecordMeta;
}

/**
 * Whether the run counts as passed: a failed grounding gate or a judge without a verdict is a
 * fail; a workflow case whose assertions failed is a fail; else the judge threshold; else "did
 * the run itself succeed" (workflow tests have neither grounding nor a judge verdict).
 */
export function outcomeOf({ result, verdict, judgeFailed, grounded, threshold, assertionsFailed }: RecordData): boolean {
  if ((grounded !== undefined && grounded < 1) || judgeFailed || assertionsFailed) return false;
  if (verdict && threshold !== undefined) return verdict.score >= threshold;
  return !result.isError;
}

/**
 * Append a record for the currently-running test. Call from a `finally` so it fires even when
 * the assertions that follow it throw — that is what keeps a failing configuration's series
 * from being silently empty.
 */
export function record(label: string, data: RecordData): void {
  const outputFile = join("outputs", RUN_ID, `${slugify(label)}.md`);
  mkdirSync(join(OUTPUTS, RUN_ID), { recursive: true });
  writeFileSync(join(RESULTS_DIR, outputFile), data.result.text);

  mkdirSync(RESULTS_DIR, { recursive: true });
  appendFileSync(RECORDS, `${JSON.stringify(recordRow(label, data, outputFile))}\n`);
}

/** The row `record()` appends. Pure apart from the vitest state it reads for the node id. */
export function recordRow(label: string, data: RecordData, outputFile: string) {
  const { result, verdict, grounded, threshold, extra, meta, indicativeMiss } = data;
  const state = expect.getState();
  const testPath = state.testPath ?? "?";
  const nodeid = `${testPath} > ${state.currentTestName ?? label}`;

  return {
    schema: 1,
    run_id: RUN_ID,
    git_sha: GIT_SHA,
    dirty: DIRTY,
    config: EVAL_CONFIG,
    nodeid,
    label,
    ...(meta && {
      tier: meta.tier,
      artifact: meta.artifact ?? basename(testPath).replace(/\.eval\.ts$/, ""),
      model: EVAL_MODEL,
      judge_model: EVAL_JUDGE_MODEL,
      fingerprint: meta.fingerprint,
    }),
    outcome: outcomeOf(data),
    ...(indicativeMiss && { indicative_miss: true }),
    score: verdict?.score,
    threshold,
    practices: verdict?.results ?? [],
    grounded,
    num_turns: result.numTurns,
    metrics: result.metrics,
    trace: {
      tools: result.toolsUsed,
      subagents: result.subagents,
      skills: result.skillsInvoked,
      reads: result.filesRead,
    },
    output_file: outputFile,
    ...extra,
  };
}
