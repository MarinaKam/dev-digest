/**
 * The committed log of a fresh eval run — pure logic, no I/O. One file per artifact:
 * `evals/logs/<tier>/<artifact>.json`. It holds only counts and names that the cases define
 * (case names, practice texts), NEVER model output, judge evidence, paths or host names.
 *
 * It is an honesty aid, not proof: anyone can edit it by hand. It protects against a forgotten
 * run, not against cheating.
 */

import { z } from "zod";
import type { Tier } from "../artifacts/fingerprint.js";

export const LOG_SCHEMA = 2;

const Count = z.number().int().nonnegative();
const LogSchema = z
  .object({
    schema: z.literal(LOG_SCHEMA),
    tier: z.enum(["skills", "agents", "workflow"]),
    artifact: z.string().min(1),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    /** sha256 over the case files only: numbers of different datasets are not one series. */
    dataset: z.string().regex(/^[0-9a-f]{64}$/),
    model: z.string(),
    judge_model: z.string(),
    last_run: z.string().regex(/^(\d{4}-\d{2}-\d{2}|unknown)$/),
    cases: z.record(
      z.string(),
      z
        .object({
          runs: Count,
          passed: Count,
          indicative_misses: Count,
          practices: z.record(z.string(), z.object({ passed: Count, total: Count }).strict()),
        })
        .strict(),
    ),
  })
  .strict();

export type EvalLog = z.infer<typeof LogSchema>;
export type LogCase = EvalLog["cases"][string];

export const logPath = (tier: Tier, artifact: string): string => `evals/logs/${tier}/${artifact}.json`;

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A record with every field a log needs. Older records (no fingerprint, model…) fail this and are ignored. */
interface LogRecord {
  run_id: string;
  config: string;
  tier: string;
  artifact: string;
  model: string;
  judge_model: string;
  fingerprint: string;
  label: string;
  outcome: boolean;
  indicative_miss?: boolean;
  practices?: { practice: string; passed: boolean }[];
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function asLogRecord(raw: unknown): LogRecord | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (![r.run_id, r.config, r.tier, r.artifact, r.model, r.judge_model, r.fingerprint, r.label].every(isStr)) return undefined;
  if (typeof r.outcome !== "boolean") return undefined;
  return r as unknown as LogRecord;
}

/** Parse records.jsonl text; a line that is not JSON (e.g. half-written by a run in progress) is skipped. */
export function parseRecordLines(text: string): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // skipped on purpose
    }
  }
  return out;
}

/**
 * Build the log of one artifact from raw records: only `config: candidate` records of this
 * artifact whose fingerprint equals `fingerprint`, and only the latest (model, judge model) pair.
 * Returns undefined when no record qualifies.
 */
export function buildLog(
  rawRecords: unknown[],
  target: { tier: Tier; artifact: string; fingerprint: string; dataset: string },
): EvalLog | undefined {
  const current = rawRecords
    .map(asLogRecord)
    .filter(
      (r): r is LogRecord =>
        r !== undefined &&
        r.config === "candidate" &&
        r.tier === target.tier &&
        r.artifact === target.artifact &&
        r.fingerprint === target.fingerprint,
    );
  if (current.length === 0) return undefined;

  // Latest run wins; on a tie the later line does (`>=` keeps moving forward).
  let latest = current[0];
  for (const r of current) if (r.run_id >= latest.run_id) latest = r;
  const rows = current.filter((r) => r.model === latest.model && r.judge_model === latest.judge_model);

  const cases: EvalLog["cases"] = {};
  for (const r of rows) {
    cases[r.label] ??= { runs: 0, passed: 0, indicative_misses: 0, practices: {} };
    const c = cases[r.label];
    c.runs += 1;
    if (r.outcome) c.passed += 1;
    if (r.indicative_miss === true) c.indicative_misses += 1;
    for (const p of Array.isArray(r.practices) ? r.practices : []) {
      if (!isStr(p?.practice)) continue;
      c.practices[p.practice] ??= { passed: 0, total: 0 };
      const s = c.practices[p.practice];
      s.total += 1;
      if (p.passed === true) s.passed += 1;
    }
  }

  // Rebuild with sorted keys so the file is the same whatever the order of the records.
  const sorted: EvalLog["cases"] = {};
  for (const label of Object.keys(cases).sort(byCodeUnit)) {
    const c = cases[label];
    const practices: LogCase["practices"] = {};
    for (const text of Object.keys(c.practices).sort(byCodeUnit)) practices[text] = c.practices[text];
    sorted[label] = { runs: c.runs, passed: c.passed, indicative_misses: c.indicative_misses, practices };
  }

  const day = /^(\d{4})(\d{2})(\d{2})/.exec(latest.run_id);
  return {
    schema: LOG_SCHEMA,
    tier: target.tier,
    artifact: target.artifact,
    fingerprint: target.fingerprint,
    dataset: target.dataset,
    model: latest.model,
    judge_model: latest.judge_model,
    last_run: day ? `${day[1]}-${day[2]}-${day[3]}` : "unknown",
    cases: sorted,
  };
}

/** Fixed key order (the builder's), two-space indent, trailing newline: a small diff. */
export const serializeLog = (log: EvalLog): string => `${JSON.stringify(log, null, 2)}\n`;

/** `oldSchema`: a valid older log (no `dataset`); it is stale, not corrupt. */
export type ParsedLog = { ok: true; log: EvalLog } | { ok: false; error: string; oldSchema?: boolean };

export function parseLog(text: string): ParsedLog {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `not valid JSON (${(e as Error).message})` };
  }
  const version = (json as { schema?: unknown } | null)?.schema;
  if (typeof version === "number" && Number.isInteger(version) && version < LOG_SCHEMA) {
    return { ok: false, oldSchema: true, error: `log schema ${version} is older than ${LOG_SCHEMA}` };
  }
  const parsed = LogSchema.safeParse(json);
  if (parsed.success) return { ok: true, log: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, error: `does not match the log schema at ${issue?.path.join(".") || "(root)"}: ${issue?.message}` };
}

/** Does a log label belong to the case `name`? A contrast case logs `name [treatment]` and `name [control]`. */
export const coversCase = (label: string, name: string): boolean => label === name || label.startsWith(`${name} [`);

/** Case names that are defined now but have no entry in the log. */
export const missingCases = (log: EvalLog, defined: string[]): string[] =>
  defined.filter((name) => !Object.keys(log.cases).some((label) => coversCase(label, name)));

// --- Old versus new ------------------------------------------------------------------------

export interface Counts {
  passed: number;
  total: number;
}

export interface Row {
  /** `case` for a whole case, `practice` for one practice of the case above it. */
  kind: "case" | "practice";
  label: string;
  old?: Counts;
  next?: Counts;
  /** The new pass rate is lower than the old one. */
  drop: boolean;
}

const rateOf = (c: Counts) => (c.total ? c.passed / c.total : 0);
const dropOf = (o?: Counts, n?: Counts) =>
  o !== undefined && n !== undefined && o.total > 0 && n.total > 0 && rateOf(n) < rateOf(o);

/** What differs between two logs that makes their numbers not one series (empty: comparable). */
export function seriesDifferences(old: EvalLog, next: EvalLog): string[] {
  const out: string[] = [];
  if (old.dataset !== next.dataset) out.push("dataset");
  if (old.model !== next.model) out.push("model");
  if (old.judge_model !== next.judge_model) out.push("judge model");
  return out;
}

/**
 * One row per case and per practice (practices under their case), sorted by name. No drop is marked
 * when the logs are not one series (see seriesDifferences).
 */
export function compareLogs(old: EvalLog | undefined, next: EvalLog): Row[] {
  const rows: Row[] = [];
  const comparable = old !== undefined && seriesDifferences(old, next).length === 0;
  const isDrop = (o?: Counts, n?: Counts) => comparable && dropOf(o, n);
  const labels = [...new Set([...Object.keys(next.cases), ...Object.keys(old?.cases ?? {})])].sort(byCodeUnit);
  for (const label of labels) {
    const n = next.cases[label];
    const o = old?.cases[label];
    const oc = o && { passed: o.passed, total: o.runs };
    const nc = n && { passed: n.passed, total: n.runs };
    rows.push({ kind: "case", label, old: oc, next: nc, drop: isDrop(oc, nc) });
    const texts = [...new Set([...Object.keys(n?.practices ?? {}), ...Object.keys(o?.practices ?? {})])].sort(byCodeUnit);
    for (const text of texts) {
      const po = o?.practices[text];
      const pn = n?.practices[text];
      rows.push({ kind: "practice", label: text, old: po, next: pn, drop: isDrop(po, pn) });
    }
  }
  return rows;
}
