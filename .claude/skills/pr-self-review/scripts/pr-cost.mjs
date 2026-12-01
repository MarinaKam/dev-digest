#!/usr/bin/env node
// Cost of this PR: what DevDigest spent reviewing one pull request, read from the local
// DevDigest API, printed as a Markdown section (or JSON with --json).
//   node pr-cost.mjs [--pr <number>] [--repo <owner/name>] [--api <url>] [--json]
// Defaults: --repo from the git remote "origin", --pr from `gh pr view` for the current
// branch, --api http://localhost:3001 (DEVDIGEST_API overrides). Only GET requests, only to a
// loopback host. The PR must have been reviewed in DevDigest for a cost to exist.
import { execFileSync } from 'node:child_process';
import { checkApiUrl, render, repoFromRemote, summarise } from './pr-cost-lib.mjs';

function fail(msg) {
  process.stderr.write(`pr-cost: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--pr' || a === '--repo' || a === '--api') {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value`);
      opts[a.slice(2)] = v;
    } else fail(`unknown argument: ${a}`);
  }
  return opts;
}

const run = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

async function getJson(api, path) {
  let res;
  try {
    // A redirect could point off the loopback host, so it is an error, not followed.
    res = await fetch(`${api}${path}`, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  } catch {
    fail(`cannot reach DevDigest at ${api} (start it with ./scripts/dev.sh, or pass --api)`);
  }
  if (!res.ok) fail(`GET ${path} answered ${res.status}`);
  try {
    return await res.json();
  } catch {
    fail(`GET ${path} did not return JSON`);
  }
}

const list = (body) => (Array.isArray(body) ? body : Array.isArray(body?.items) ? body.items : []);

const opts = parseArgs(process.argv.slice(2));
const api = checkApiUrl(opts.api ?? process.env.DEVDIGEST_API ?? 'http://localhost:3001');
if (!api) fail('--api must be an http(s) URL on localhost, 127.0.0.1 or [::1]');

const repo = opts.repo ?? repoFromRemote(run('git', ['remote', 'get-url', 'origin']));
if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) fail('cannot tell the repository; pass --repo owner/name');

// gh may default to the upstream of a fork, so name the repository and the branch.
const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
const prText =
  opts.pr ?? (branch ? run('gh', ['pr', 'view', branch, '--repo', repo, '--json', 'number', '-q', '.number']) : '');
if (!/^[1-9][0-9]{0,8}$/.test(prText)) fail('cannot tell the pull request number; pass --pr <number>');
const pr = Number(prText);

const repoRow = list(await getJson(api, '/repos')).find(
  (r) => typeof r?.full_name === 'string' && r.full_name.toLowerCase() === repo.toLowerCase(),
);
if (!repoRow || typeof repoRow.id !== 'string') fail(`${repo} is not connected in DevDigest`);

const pull = list(await getJson(api, `/repos/${encodeURIComponent(repoRow.id)}/pulls`)).find((p) => p?.number === pr);
if (!pull || typeof pull.id !== 'string') fail(`${repo}#${pr} is not in DevDigest (sync the repository first)`);

const runs = await getJson(api, `/pulls/${encodeURIComponent(pull.id)}/runs`);
const report = summarise(list(runs), { repo, pr });
process.stdout.write(opts.json ? `${JSON.stringify(report, null, 2)}\n` : render(report));
