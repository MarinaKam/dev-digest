/**
 * eval:log — the committed log of a fresh eval run. Evals cost model sessions, so they run
 * locally; CI only checks, for free, that a log of the current version exists.
 *
 *   pnpm eval:log                              # write evals/logs/<tier>/<artifact>.json from results/records.jsonl
 *   pnpm eval:log --check [--base <ref>]       # no model, no network; prints old vs new numbers
 *   pnpm eval:log --stale                      # JSON {"skills":[],"agents":[]} without a fresh log (CI)
 *
 * With --base, an artifact (skill or agent) that changed since the merge base with <ref> must have
 * a log of its current version, else exit 1. Without --base, freshness is only a warning.
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, RESULTS_DIR } from "./artifacts/paths.js";
import { CheckError, checkLogs, listDefinedCases, renderCheck, staleArtifacts, writeLogs } from "./logs/check.js";
import { parseRecordLines } from "./logs/log.js";

const USAGE = "usage: pnpm eval:log [--check [--base <ref>] | --stale]";

function parseArgs(argv: string[]): { check: boolean; stale: boolean; base?: string } {
  let check = false;
  let stale = false;
  let base: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") check = true;
    else if (argv[i] === "--stale") stale = true;
    else if (argv[i] === "--base" && argv[i + 1] !== undefined) base = argv[++i];
    else throw new CheckError(`unknown argument '${argv[i]}'. ${USAGE}`);
  }
  if (base !== undefined && !check) throw new CheckError(`--base needs --check. ${USAGE}`);
  if (stale && (check || base !== undefined)) throw new CheckError(`--stale stands alone. ${USAGE}`);
  return { check, stale, base };
}

function main(): number {
  const { check, stale, base } = parseArgs(process.argv.slice(2));

  if (stale) {
    // stdout is exactly one JSON line; any error throws and fails the caller.
    console.log(JSON.stringify(staleArtifacts({ repoRoot: REPO_ROOT, listCases: listDefinedCases })));
    return 0;
  }

  if (check) {
    const result = checkLogs({ repoRoot: REPO_ROOT, base, listCases: listDefinedCases });
    const { text, markdown } = renderCheck(result);
    console.log(text);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) appendFileSync(summary, markdown);
    return result.exitCode;
  }

  const file = join(RESULTS_DIR, "records.jsonl");
  const records = existsSync(file) ? parseRecordLines(readFileSync(file, "utf8")) : [];
  const result = writeLogs({ repoRoot: REPO_ROOT, records, listCases: listDefinedCases });
  for (const w of result.written) console.log(`wrote ${w}`);
  for (const s of result.skipped) console.log(`skipped ${s}`);
  if (result.written.length === 0 && result.skipped.length === 0) console.log("no eval artifacts found");
  return result.failed ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(`eval:log: ${e instanceof CheckError ? e.message : `failed: ${(e as Error).message}`}`);
  process.exitCode = 1;
}
