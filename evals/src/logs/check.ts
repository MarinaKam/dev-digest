/**
 * `pnpm eval:log` and `pnpm eval:log --check`: write the committed log of a fresh run, and check
 * (no model, no network) that a log of a fresh run exists. All I/O of the log feature lives here;
 * the counting and comparing is in log.ts, the tables in report.ts.
 *
 * Git is called with argument arrays (no shell) and a ref that starts with `-` is refused.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { artifactFingerprint, datasetHash, type Tier } from "../artifacts/fingerprint.js";
import { EVALS_DIR } from "../artifacts/paths.js";
import {
  buildLog,
  compareLogs,
  logPath,
  missingCases,
  parseLog,
  seriesDifferences,
  serializeLog,
  type EvalLog,
} from "./log.js";
import { renderMarkdown, renderText, type ArtifactTable } from "./report.js";

export interface Artifact {
  tier: Tier;
  artifact: string;
}

/** Case names defined now, per `<tier>/<artifact>`. Real implementation: `vitest list`, no model. */
export type ListCases = () => Map<string, string[]>;

export const keyOf = (a: Artifact): string => `${a.tier}/${a.artifact}`;

/** Every artifact that has an eval: a folder in evals/skills or evals/agents, a file in evals/workflow. */
export function discoverArtifacts(repoRoot: string): Artifact[] {
  const out: Artifact[] = [];
  for (const tier of ["skills", "agents"] as const) {
    const dir = join(repoRoot, "evals", tier);
    if (!existsSync(dir)) continue;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) out.push({ tier, artifact: e.name });
    }
  }
  const wf = join(repoRoot, "evals", "workflow");
  if (existsSync(wf)) {
    for (const f of readdirSync(wf)) {
      if (f.endsWith(".eval.ts")) out.push({ tier: "workflow", artifact: f.replace(/\.eval\.ts$/, "") });
    }
  }
  return out.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
}

/** The eval files of an artifact, relative to evals/, for the command the user should run. */
function evalFiles(repoRoot: string, a: Artifact): string[] {
  const dir = a.tier === "workflow" ? join(repoRoot, "evals", "workflow") : join(repoRoot, "evals", a.tier, a.artifact);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".eval.ts")) : [];
  const wanted = a.tier === "workflow" ? files.filter((f) => f === `${a.artifact}.eval.ts`) : files;
  return wanted.map((f) => (a.tier === "workflow" ? `workflow/${f}` : `${a.tier}/${a.artifact}/${f}`));
}

/** Real `ListCases`: `vitest list --json` imports the eval files and starts no session. */
export const listDefinedCases: ListCases = () => {
  const bin = join(EVALS_DIR, "node_modules", ".bin", "vitest");
  const out = execFileSync(bin, ["list", "--json"], { cwd: EVALS_DIR, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const tests = JSON.parse(out) as { name: string; file: string }[];
  const byKey = new Map<string, string[]>();
  for (const t of tests) {
    const parts = relative(EVALS_DIR, t.file).split(sep);
    const tier = parts[0];
    let artifact: string | undefined;
    if (tier === "skills" || tier === "agents") artifact = parts[1];
    else if (tier === "workflow") artifact = basename(t.file).replace(/\.eval\.ts$/, "");
    if (!artifact) continue;
    const name = t.name.includes(" > ") ? t.name.slice(t.name.indexOf(" > ") + 3) : t.name;
    const key = `${tier}/${artifact}`;
    byKey.set(key, [...(byKey.get(key) ?? []), name]);
  }
  return byKey;
};

/** The commands to run in evals/: the run (real model sessions), the log, then commit the log. */
const runCommand = (repoRoot: string, a: Artifact): string[] => [
  `pnpm exec vitest run ${evalFiles(repoRoot, a).join(" ")}`,
  "pnpm eval:log",
  `commit ${logPath(a.tier, a.artifact)}`,
];

// --- eval:log (write) -----------------------------------------------------------------------

export interface WriteResult {
  written: string[];
  /** Artifacts that got no log, with the reason. */
  skipped: string[];
  failed: boolean;
}

export function writeLogs(opts: {
  repoRoot: string;
  records: unknown[];
  listCases: ListCases;
}): WriteResult {
  const { repoRoot, records } = opts;
  const defined = opts.listCases();
  const result: WriteResult = { written: [], skipped: [], failed: false };
  for (const a of discoverArtifacts(repoRoot)) {
    const name = keyOf(a);
    const log = buildLog(records, {
      ...a,
      fingerprint: artifactFingerprint(a.tier, a.artifact, repoRoot),
      dataset: datasetHash(a.tier, a.artifact, repoRoot),
    });
    if (!log) {
      result.skipped.push(`${name}: no record of a run of the current version. Run, in evals/: ${runCommand(repoRoot, a)[0]}`);
      continue;
    }
    const missing = missingCases(log, defined.get(name) ?? []);
    if (missing.length) {
      result.failed = true;
      result.skipped.push(`${name}: the run is incomplete, no record for: ${missing.join("; ")}. Run all of its cases.`);
      continue;
    }
    const file = join(repoRoot, logPath(a.tier, a.artifact));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, serializeLog(log));
    result.written.push(logPath(a.tier, a.artifact));
  }
  return result;
}

// --- eval:log --check -----------------------------------------------------------------------

export class CheckError extends Error {}

const git = (repoRoot: string, args: string[]): string =>
  execFileSync("git", ["--literal-pathspecs", ...args], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** The merge base of `ref` and HEAD. An unknown ref is an error, never a silent pass. */
export function resolveMergeBase(repoRoot: string, ref: string): string {
  if (ref.startsWith("-")) throw new CheckError(`refusing base ref '${ref}': a ref must not start with '-'`);
  let sha: string;
  try {
    sha = git(repoRoot, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim();
  } catch {
    throw new CheckError(`unknown base ref '${ref}' (fetch it, or pass another with --base)`);
  }
  try {
    return git(repoRoot, ["merge-base", sha, "HEAD"]).trim();
  } catch {
    throw new CheckError(`no merge base between '${ref}' and HEAD (the checkout needs the full history: fetch-depth: 0)`);
  }
}

/** Files that make up the measured text of a skill or an agent, and its case files. */
function pathspecs(a: Artifact): string[] {
  if (a.tier === "skills") {
    return [`.claude/skills/${a.artifact}/SKILL.md`, `.claude/skills/${a.artifact}/references`, `evals/skills/${a.artifact}`];
  }
  return [`.claude/agents/${a.artifact}.md`, `evals/agents/${a.artifact}`];
}

function changedSince(repoRoot: string, mergeBase: string, a: Artifact): boolean {
  const specs = pathspecs(a);
  const changed = git(repoRoot, ["diff", "--name-only", mergeBase, "--", ...specs]).trim();
  const untracked = git(repoRoot, ["ls-files", "--others", "--exclude-standard", "--", ...specs]).trim();
  return changed.length > 0 || untracked.length > 0;
}

function logAtBase(repoRoot: string, mergeBase: string, a: Artifact): EvalLog | undefined | "unreadable" | "old-schema" {
  let text: string;
  try {
    text = git(repoRoot, ["show", `${mergeBase}:${logPath(a.tier, a.artifact)}`]);
  } catch {
    return undefined; // no log at the base
  }
  const parsed = parseLog(text);
  if (parsed.ok) return parsed.log;
  return parsed.oldSchema ? "old-schema" : "unreadable";
}

export interface Finding {
  level: "error" | "warning";
  artifact: string;
  message: string;
}

export interface CheckResult {
  findings: Finding[];
  tables: ArtifactTable[];
  exitCode: 0 | 1;
}

export type Freshness =
  | { state: "fresh"; log: EvalLog }
  /** A log is missing, of an older version, or lacks a case; `log` is set when one was read. */
  | { state: "stale"; message: string; log?: EvalLog }
  /** The artifact cannot be read or its log is malformed: never fresh, and an error for --check. */
  | { state: "error"; message: string; log?: undefined };

/**
 * The one freshness decision, shared by `--check` and `--stale`: is a log of the CURRENT version
 * committed, with an entry for every defined case? An empty or unknown case list is never fresh,
 * so the answer cannot pass on an empty list.
 */
export function judgeFreshness(repoRoot: string, a: Artifact, definedCases: string[] | undefined): Freshness {
  const rel = logPath(a.tier, a.artifact);
  let current: string;
  try {
    current = artifactFingerprint(a.tier, a.artifact, repoRoot);
  } catch (e) {
    return { state: "error", message: `cannot read the artifact the eval measures: ${(e as Error).message.replaceAll(repoRoot, "<repo>")}` };
  }
  const file = join(repoRoot, rel);
  if (!existsSync(file)) return { state: "stale", message: `no log at ${rel}` };
  const parsed = parseLog(readFileSync(file, "utf8"));
  if (!parsed.ok && parsed.oldSchema) {
    return { state: "stale", message: `${rel} has an older log schema (${parsed.error}); run the evals again and \`pnpm eval:log\`` };
  }
  if (!parsed.ok) return { state: "error", message: `${rel} is malformed: ${parsed.error}` };
  const log = parsed.log;
  if (log.tier !== a.tier || log.artifact !== a.artifact) {
    return { state: "error", message: `${rel} is malformed: it says ${log.tier}/${log.artifact}` };
  }
  if (log.fingerprint !== current) return { state: "stale", message: "the log is of an older version (fingerprint differs)", log };
  if (!definedCases || definedCases.length === 0) {
    return { state: "stale", message: "no defined cases were found for the artifact, so the log cannot be checked", log };
  }
  const missing = missingCases(log, definedCases);
  if (missing.length) return { state: "stale", message: `the log has no entry for: ${missing.join("; ")}`, log };
  return { state: "fresh", log };
}

/** Skills and agents WITHOUT a fresh log (a malformed log or an unreadable artifact counts as not fresh). */
export interface StaleResult {
  skills: string[];
  agents: string[];
  /** Artifacts that were left out because their log is fresh, with the numbers for a log line. */
  fresh: { tier: "skills" | "agents"; artifact: string; cases: number; cases_passed: number }[];
}

export function staleArtifacts(opts: { repoRoot: string; listCases: ListCases }): StaleResult {
  const defined = opts.listCases();
  const out: StaleResult = { skills: [], agents: [], fresh: [] };
  for (const a of discoverArtifacts(opts.repoRoot)) {
    if (a.tier === "workflow") continue;
    const verdict = judgeFreshness(opts.repoRoot, a, defined.get(keyOf(a)));
    if (verdict.state !== "fresh") {
      out[a.tier].push(a.artifact);
      continue;
    }
    const cases = Object.values(verdict.log.cases);
    out.fresh.push({
      tier: a.tier,
      artifact: a.artifact,
      cases: cases.length,
      cases_passed: cases.filter((c) => c.passed === c.runs).length,
    });
  }
  return out;
}

export function checkLogs(opts: { repoRoot: string; base?: string; listCases: ListCases }): CheckResult {
  const { repoRoot, base } = opts;
  const findings: Finding[] = [];
  const tables: ArtifactTable[] = [];
  const mergeBase = base ? resolveMergeBase(repoRoot, base) : undefined;
  const defined = opts.listCases();

  for (const a of discoverArtifacts(repoRoot)) {
    const name = keyOf(a);
    const add = (level: Finding["level"], message: string) => findings.push({ level, artifact: name, message });

    const verdict = judgeFreshness(repoRoot, a, defined.get(name));
    if (verdict.state === "error") {
      add("error", verdict.message);
      continue;
    }
    const log = verdict.log;
    const problem = verdict.state === "stale" ? verdict.message : undefined;

    if (problem) {
      const changed = mergeBase !== undefined && a.tier !== "workflow" ? changedSince(repoRoot, mergeBase, a) : undefined;
      if (changed) {
        add("error", `${problem}, and the artifact or its cases changed since ${base}. Run locally, in evals/:\n  ${runCommand(repoRoot, a).join("\n  ")}`);
      } else {
        const why = a.tier === "workflow" ? " (workflow: warning only)" : mergeBase ? " (unchanged since the base)" : " (no --base: freshness is a warning)";
        add("warning", `${problem}${why}`);
      }
    }

    if (log) {
      let old: EvalLog | undefined;
      let oldSchema = false;
      if (mergeBase) {
        const atBase = logAtBase(repoRoot, mergeBase, a);
        if (atBase === "unreadable") add("warning", "the log at the base is unreadable, no old numbers");
        else if (atBase === "old-schema") oldSchema = true;
        else old = atBase;
      }
      const rows = compareLogs(old, log);
      const diff = old ? seriesDifferences(old, log) : [];
      const notOneSeries = oldSchema
        ? "the old log has an older schema and no dataset, so the numbers are not comparable; no drops are marked"
        : diff.length
          ? `the ${diff.join(" and ")} differ${diff.length === 1 ? "s" : ""} between the old and the new log, so the numbers are not one series; no drops are marked`
          : undefined;
      tables.push({ name, log, hadOld: old !== undefined, rows, notOneSeries });
      for (const r of rows.filter((r) => r.drop)) {
        add("warning", `drop in ${r.kind} '${r.label}' (one Haiku run is noisy, this is not a failure)`);
      }
    }
  }
  return { findings, tables, exitCode: findings.some((f) => f.level === "error") ? 1 : 0 };
}

export function renderCheck(result: CheckResult): { text: string; markdown: string } {
  const text = [
    ...result.tables.map(renderText),
    ...result.findings.map((f) => `${f.level === "error" ? "ERROR" : "warning"} ${f.artifact}: ${f.message}`),
    result.exitCode === 0 ? "eval log check: ok" : "eval log check: FAILED",
  ].join("\n\n");
  const md = [
    "## Eval logs",
    ...result.tables.map(renderMarkdown),
    ...result.findings.map((f) => `- **${f.level}** \`${f.artifact}\`: ${f.message.replace(/\n\s*/g, " ")}`),
  ].join("\n\n");
  return { text, markdown: `${md}\n` };
}
