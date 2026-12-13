#!/usr/bin/env node
// PreToolUse hook (Bash): before a `git push`, runs the server unit suite with a fixed command
// and denies the push when a test fails. It is a separate check next to the pr-self-review gate
// (which stays the review check and runs no tests).
//
// The command never takes anything from the pushed line: a fixed argument list, no shell, the
// folder `server/` of the checkout, an environment of five variables. The reason of a denial
// holds a count and file names that match a strict pattern, never test output.
// It fails closed: a call it cannot read, a crash of the hook (exit 2) or a runner that does not
// finish twice denies the push. There is no override; the user's own terminal is not bound by it.
//
// Run by hand: `node .claude/hooks/push-test-gate.mjs check`.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardedActions, isDocsOnly, readToolCall } from '../skills/pr-self-review/scripts/lib.mjs';

export const LIMIT_MS = 240_000;
const LOG_NAME = 'push-test-gate.log';
/** Folders whose files the tests read from disk: uncommitted changes there are not what is pushed. */
const TESTED_FOLDERS = ['server', 'reviewer-core', 'client/src/vendor/shared'];
const RUNNER = ['node_modules', '.bin', 'vitest'];
const FILE_NAME = /^test\/[\w./-]+\.test\.ts$/;
const INSTALL = 'cd server && pnpm install --frozen-lockfile';

/**
 * A line with a push is let through only when it is one plain `git push`: words of safe characters
 * only (no quote, `$`, `;`, `&`, `|`, parenthesis, backtick, `+`, `*` or line end), so no other
 * command, wrapper, variable prefix or substitution can ride along. Anything else is denied.
 */
const PLAIN_PUSH = /^git[ \t]+push(?:[ \t]+[\w./:-]+)*$/;
/** Exact spellings only: git accepts abbreviations such as `--mir`, so none is allowed. */
const PUSH_OPTIONS = new Set(['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose']);
const REMOTE_NAME = /^\w[\w.-]*$/;

/** True for a push of the current branch only: no refspec, HEAD, the branch, or src:dst on the branch. */
export function isPlainBranchPush(command, branch) {
  const text = command.trim();
  if (!PLAIN_PUSH.test(text)) return false;
  const words = text.split(/[ \t]+/).slice(2);
  if (words.some((word) => word.startsWith('-') && !PUSH_OPTIONS.has(word))) return false;
  const [remote, refspec, ...rest] = words.filter((word) => !word.startsWith('-'));
  if (remote === undefined) return true;
  if (rest.length > 0 || !REMOTE_NAME.test(remote)) return false;
  if (refspec === undefined || refspec === 'HEAD' || refspec === branch) return true;
  const [source, destination, ...more] = refspec.split(':');
  return more.length === 0 && branch !== null && destination === branch && (source === 'HEAD' || source === branch);
}

function currentBranch(cwd) {
  try {
    return git(cwd, 'symbolic-ref', '--short', '-q', 'HEAD').trim() || null;
  } catch {
    return null;
  }
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

const lines = (text) => text.split('\n').filter(Boolean);

function mergeBaseFiles(root) {
  try {
    const base = git(root, 'merge-base', 'refs/remotes/origin/main', 'HEAD').trim();
    // No rename detection: a .ts file renamed to .md must list the old .ts path too.
    return lines(git(root, 'diff', '--no-renames', '--name-only', base, 'HEAD'));
  } catch {
    return [];
  }
}

function dirtyFiles(root) {
  return lines(git(root, 'status', '--porcelain', '--untracked-files=all', '--', ...TESTED_FOLDERS));
}

function logDenial(root, kind, detail) {
  try {
    const head = git(root, 'rev-parse', '--short', 'HEAD').trim();
    const common = resolve(root, git(root, 'rev-parse', '--git-common-dir').trim());
    appendFileSync(join(common, LOG_NAME), `${new Date().toISOString()} ${head} ${kind} ${detail}\n`);
  } catch {
    // The log is for the user; a failure to write it must not change the decision.
  }
}

/** The environment of the test run: five variables, nothing of the parent's. */
export function childEnvironment(parent = process.env) {
  const env = { CI: '1' };
  for (const name of ['PATH', 'HOME', 'TMPDIR', 'LANG']) if (parent[name] !== undefined) env[name] = parent[name];
  return env;
}

/** The fixed argument list; only the report path (a fresh `mkdtemp` folder) varies. */
export function runnerArgs(reportPath) {
  return ['run', '--exclude', '**/*.it.test.ts', '--reporter=json', `--outputFile=${reportPath}`];
}

/** One run. Resolves `{ report }` (parsed JSON or null), `{ timedOut }`; never rejects. */
function runOnce(root, limitMs) {
  const folder = mkdtempSync(join(tmpdir(), 'push-test-gate-'));
  const reportPath = join(folder, 'report.json');
  return new Promise((done) => {
    let timedOut = false;
    const finish = (exit) => {
      clearTimeout(timer);
      let report = null;
      try {
        report = JSON.parse(readFileSync(reportPath, 'utf8'));
      } catch {
        report = null;
      }
      rmSync(folder, { recursive: true, force: true });
      done({ report, exit, timedOut });
    };
    // No shell, output ignored: nothing the tests print is ever read.
    const child = spawn(join(root, 'server', ...RUNNER), runnerArgs(reportPath), {
      cwd: join(root, 'server'),
      env: childEnvironment(),
      stdio: ['ignore', 'ignore', 'ignore'],
      detached: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, limitMs);
    child.once('error', () => finish(null));
    child.once('close', (code) => finish(code));
  });
}

/** Failed file names that match the strict pattern, relative to `server/`. */
function failedFiles(report, root) {
  const names = (report.testResults ?? [])
    .filter((file) => file?.status === 'failed' && typeof file.name === 'string')
    .map((file) => relative(join(root, 'server'), file.name));
  return names.filter((name) => FILE_NAME.test(name) && !name.split('/').includes('..'));
}

/** `pass` | `fail` (a report that says so) | `unfinished` (no usable report). */
function judge(result, root) {
  const { report, exit } = result;
  if (!report || typeof report !== 'object' || typeof report.success !== 'boolean') return { kind: 'unfinished' };
  const count = Number.isInteger(report.numFailedTests) ? report.numFailedTests : 0;
  const files = failedFiles(report, root);
  const fileFailed = (report.testResults ?? []).some((file) => file?.status === 'failed');
  if (!report.success || count > 0 || fileFailed) return { kind: 'fail', count, files };
  return exit === 0 ? { kind: 'pass' } : { kind: 'unfinished' };
}

/** Runs the suite (one repeat of a run with no report). Returns `{ ok: true }` or `{ deny, kind, detail }`. */
export async function runSuite(root, { limitMs = LIMIT_MS } = {}) {
  if (!existsSync(join(root, 'server', ...RUNNER))) {
    return { deny: `server/node_modules is missing: run \`${INSTALL}\`, then push again.`, kind: 'no-runner', detail: '-' };
  }
  let last = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await runOnce(root, limitMs);
    const verdict = judge(result, root);
    if (verdict.kind === 'pass') return { ok: true };
    if (verdict.kind === 'fail') {
      const named = verdict.files.length > 0 ? ` Failed files: ${verdict.files.join(', ')}.` : '';
      return {
        deny: `Server unit tests failed: ${verdict.count} failed test(s).${named} Run \`cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'\` and fix them before pushing.`,
        kind: 'failed',
        detail: `failed=${verdict.count} files=${verdict.files.length}`,
      };
    }
    last = result;
  }
  const cause = last?.timedOut ? `over ${Math.round(limitMs / 1000)} s` : 'no report';
  return {
    deny: `No test failed; the runner did not finish (${cause}), twice. Run \`cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'\` yourself, then push again.`,
    kind: 'unfinished',
    detail: cause === 'no report' ? 'crash' : 'timeout',
  };
}

/** The checks that need a checkout: docs-only, uncommitted files, the run. */
export async function checkCheckout(cwd, options) {
  let root;
  try {
    root = git(cwd, 'rev-parse', '--show-toplevel').trim();
  } catch {
    return { deny: 'The push gate cannot find the git checkout of the call; run `git push` from the root of the checkout.' };
  }
  if (isDocsOnly(mergeBaseFiles(root))) return { ok: true };
  const dirty = dirtyFiles(root);
  if (dirty.length > 0) {
    logDenial(root, 'dirty', `files=${dirty.length}`);
    return {
      deny: `Commit first: ${dirty.length} uncommitted or untracked file(s) in server/, reviewer-core/ or client/src/vendor/shared/, and the tests read the disk, not the commit.`,
    };
  }
  const result = await runSuite(root, options);
  if (result.ok) return result;
  logDenial(root, result.kind, result.detail);
  return { deny: result.deny };
}

/** The decision for one PreToolUse payload: `{ allow: true }` or `{ deny: reason }`. */
export async function decide(stdin, options) {
  const call = readToolCall(stdin);
  if (call.deny) return { deny: `Blocked by the push test gate: ${call.deny}.` };
  if (call.allow) return { allow: true };
  if (!guardedActions(call.command).includes('git push')) return { allow: true };
  if (!call.cwd || !isAbsolute(call.cwd)) return { deny: 'The push gate got no working folder; run `git push` from the root of the checkout.' };
  if (!isPlainBranchPush(call.command, currentBranch(call.cwd))) {
    return {
      deny: 'Run `git push` alone from the root of the checkout, as one plain command that pushes the current branch (no other command, no refspec for another branch, only -u, -q, -v): the push test gate tests the checkout it is run in.',
    };
  }
  const result = await checkCheckout(call.cwd, options);
  return result.ok ? { allow: true } : { deny: result.deny };
}

function writeDeny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }),
  );
}

async function main() {
  if (process.argv[2] === 'check') {
    const started = Date.now();
    const result = await checkCheckout(process.cwd());
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(`${result.ok ? 'pass' : `deny: ${result.deny}`} (${seconds} s)\n`);
    process.exit(result.ok ? 0 : 1);
  }
  const decision = await decide(readFileSync(0, 'utf8'));
  if (decision.deny) writeDeny(decision.deny);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`push test gate crashed: ${error?.message ?? error}\n`);
    process.exit(2);
  });
}
