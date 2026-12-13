#!/usr/bin/env node
// Workflow retro metrics: reads one Claude Code session journal and its subagent journals and
// prints the metrics as Markdown (or JSON with --json). Read-only on the journals.
//   node retro.mjs [--session <id>] [--project-dir <dir>] [--prices <json>]
//                  [--useful <n> --useful-label <spec|finding|...>] [--json]
//                  [--ledger <path.md> --label <text> [--recommendation <text>]]
// Defaults: --project-dir ~/.claude/projects/<cwd with every non-alphanumeric as "-">,
// --session the newest *.jsonl in it. --prices is USD per million tokens per model, e.g.
// {"claude-opus-5-5":{"input":5,"output":25,"cache_write":6.25,"cache_read":0.5}}; without it
// every cost is "n/a" (no price table ships with the script, prices change).
// --ledger appends one summary line to a Markdown file inside the git repository and writes its
// header when the file is empty. It is the only write the script makes (see ledger-io.mjs): no
// symlink anywhere on the path, and outside a git repository it is refused.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { appendLedger } from './ledger-io.mjs';
import {
  analyseSession,
  LEDGER_HEADER,
  ledgerLine,
  parseJsonl,
  parsePrices,
  projectFolderName,
  render,
} from './retro-lib.mjs';

function fail(msg) {
  process.stderr.write(`retro: ${msg}\n`);
  process.exit(2);
}

const VALUE_FLAGS = ['--session', '--project-dir', '--prices', '--useful', '--useful-label', '--ledger', '--label', '--recommendation'];

function parseArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (VALUE_FLAGS.includes(a)) {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value`);
      opts[a.slice(2)] = v;
    } else fail(`unknown argument: ${a}`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

const projectDir = resolve(opts['project-dir'] ?? join(homedir(), '.claude', 'projects', projectFolderName(process.cwd())));
if (!existsSync(projectDir)) fail(`no journal folder at ${projectDir}; pass --project-dir`);

let sessionId = opts.session;
if (sessionId !== undefined && !/^[A-Za-z0-9_-]{1,100}$/.test(sessionId)) fail('--session must be a session id');
if (!sessionId) {
  const newest = readdirSync(projectDir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ f, t: statSync(join(projectDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  if (!newest) fail(`no session journal in ${projectDir}`);
  sessionId = newest.f.slice(0, -'.jsonl'.length);
}
const sessionFile = join(projectDir, `${sessionId}.jsonl`);
if (!existsSync(sessionFile)) fail(`no journal ${sessionFile}`);

let prices = null;
try {
  prices = parsePrices(opts.prices);
} catch (err) {
  fail(err.message);
}

let useful = null;
if (opts.useful !== undefined) {
  if (!/^[1-9][0-9]{0,6}$/.test(opts.useful)) fail('--useful takes a positive whole number');
  useful = Number(opts.useful);
}

const read = (file) => parseJsonl(readFileSync(file, 'utf8')).entries;
const subDir = join(projectDir, sessionId, 'subagents');
const agents = [];
if (existsSync(subDir)) {
  for (const f of readdirSync(subDir).sort()) {
    const m = /^agent-([A-Za-z0-9_-]+)\.jsonl$/.exec(f);
    if (!m) continue;
    const metaFile = join(subDir, `agent-${m[1]}.meta.json`);
    let meta = {};
    try {
      meta = JSON.parse(readFileSync(metaFile, 'utf8'));
    } catch {
      meta = {};
    }
    agents.push({ agentId: m[1], meta, entries: read(join(subDir, f)) });
  }
}

const report = analyseSession(
  { sessionId, main: read(sessionFile), agents },
  { prices, useful, usefulLabel: opts['useful-label'] ?? null },
);

// The git root, or null outside a repository: the ledger is then refused, never written to cwd.
const repoRoot = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
})();

if (opts.ledger !== undefined) {
  if (!opts.label) fail('--ledger needs --label <workflow name>');
  const date = new Date().toISOString().slice(0, 10);
  const line = ledgerLine(report, { date, label: opts.label, recommendation: opts.recommendation });
  try {
    const written = appendLedger(repoRoot, opts.ledger, LEDGER_HEADER, line);
    process.stderr.write(`retro: appended one line to ${written}\n`);
  } catch (err) {
    fail(err.message);
  }
}

process.stdout.write(opts.json ? `${JSON.stringify(report, null, 2)}\n` : render(report, { root: repoRoot ?? process.cwd(), home: homedir() }));
