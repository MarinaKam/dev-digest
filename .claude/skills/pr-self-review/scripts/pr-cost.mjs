#!/usr/bin/env node
// Cost of this PR: sums Claude Code transcript usage for one git branch and prints a
// Markdown section (or JSON with --json).
//   node pr-cost.mjs [--branch <name>] [--projects-dir <dir>] [--since <ISO>] [--json]
// Transcripts live in ~/.claude/projects/<slug>/, where <slug> is the repo path with every
// character that is not a letter or digit turned into "-". Only counts, model ids and agent
// names are printed; transcript text, tool input and paths never are (see pr-cost-lib.mjs).
// An agent name is the meta file's `name` only when it is a plain identifier, otherwise the
// file stem (agent-<id>); the meta `description` is free text and is never read for a label.
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { aggregate, MAIN_SESSION, parseLine, render } from './pr-cost-lib.mjs';

function parseArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--branch' || a === '--projects-dir' || a === '--since') {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value`);
      opts[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    } else fail(`unknown argument: ${a}`);
  }
  if (opts.since && Number.isNaN(Date.parse(opts.since))) fail('--since must be an ISO date, e.g. 2026-11-30T00:00:00Z');
  return opts;
}

function fail(msg) {
  process.stderr.write(`pr-cost: ${msg}\n`);
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

const MAX_LINE = 5 * 1024 * 1024;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

async function* records(file, stats) {
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.length > MAX_LINE) {
      stats.unreadable += 1;
      continue;
    }
    if (line.length > 2 && line.includes('"assistant"')) {
      const record = parseLine(line);
      if (record) yield record;
    }
  }
}

/** Every transcript file under the projects dir with the agent label it belongs to. */
async function transcriptFiles(dir, stats) {
  const files = [];
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    if (ent.isFile() && ent.name.endsWith('.jsonl')) files.push({ file: join(dir, ent.name), agent: MAIN_SESSION });
    else if (ent.isDirectory()) {
      const sub = join(dir, ent.name, 'subagents');
      let subEntries = [];
      try {
        subEntries = await readdir(sub, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const sent of subEntries.filter((x) => x.name.endsWith('.jsonl'))) {
        if (!sent.isFile()) {
          stats.unreadable += 1;
          continue;
        }
        const stem = sent.name.replace(/\.jsonl$/, '');
        const meta = await readJson(join(sub, `${stem}.meta.json`));
        const name = meta && typeof meta.name === 'string' && SAFE_NAME.test(meta.name) ? meta.name : stem;
        files.push({ file: join(sub, sent.name), agent: name });
      }
    }
  }
  return files;
}

const opts = parseArgs(process.argv.slice(2));
let branch = opts.branch;
let projectsDir = opts.projectsDir;
try {
  branch ??= git('rev-parse', '--abbrev-ref', 'HEAD');
  projectsDir ??= join(homedir(), '.claude', 'projects', git('rev-parse', '--show-toplevel').replace(/[^a-zA-Z0-9]/g, '-'));
} catch {
  fail('not inside a git repository; pass --branch and --projects-dir');
}

const stats = { unreadable: 0 };
let files;
try {
  files = await transcriptFiles(projectsDir, stats);
} catch {
  fail('cannot read the projects directory (use --projects-dir)');
}

const entries = [];
for (const { file, agent } of files) {
  const found = [];
  try {
    for await (const record of records(file, stats)) {
      if (record.branch === branch) found.push({ agent, record });
    }
  } catch {
    stats.unreadable += 1;
    continue;
  }
  entries.push(...found);
}
const report = aggregate(entries, { branch, since: opts.since, unreadable: stats.unreadable });
process.stdout.write(opts.json ? `${JSON.stringify(report, null, 2)}\n` : render(report));
