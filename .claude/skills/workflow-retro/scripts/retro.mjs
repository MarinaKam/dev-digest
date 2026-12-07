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
// --ledger appends one summary line to a Markdown file inside the repository and creates the
// file with its header when absent. It is the only write the script makes.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  analyseSession,
  LEDGER_HEADER,
  ledgerLine,
  ledgerPathInside,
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

const repoRoot = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return process.cwd();
  }
})();

if (opts.ledger !== undefined) {
  if (!opts.label) fail('--ledger needs --label <workflow name>');
  const root = realpathSync(repoRoot);
  const target = ledgerPathInside(root, opts.ledger, { resolve, relative, isAbsolute });
  if (!target) fail(`--ledger must be a .md file inside the repository (${root})`);
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) fail('--ledger must not be a symlink');
  // The closest existing folder must resolve inside the repository too (no symlinked folder).
  let probe = dirname(target);
  while (!existsSync(probe)) probe = dirname(probe);
  const realProbe = realpathSync(probe);
  if (realProbe !== root && !realProbe.startsWith(`${root}/`)) fail('--ledger folder resolves outside the repository');
  mkdirSync(dirname(target), { recursive: true });
  try {
    writeFileSync(target, LEDGER_HEADER, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') fail(`cannot create ${target}: ${err.code}`);
  }
  const date = new Date().toISOString().slice(0, 10);
  appendFileSync(target, ledgerLine(report, { date, label: opts.label, recommendation: opts.recommendation }));
  process.stderr.write(`retro: appended one line to ${relative(root, target)}\n`);
}

process.stdout.write(opts.json ? `${JSON.stringify(report, null, 2)}\n` : render(report, { root: repoRoot, home: homedir() }));
