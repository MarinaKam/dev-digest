#!/usr/bin/env node
// Fills one placeholder line of a pull request description, keeping the rest as it is now.
//   node pr-body.mjs --pr <number> --placeholder VIDEO_LINK_HERE --value-file <file> [--repo owner/name]
// Reads the current body with `gh pr view`, so edits made on GitHub survive, and saves it
// with `gh pr edit --body-file`. Used after the demo video is uploaded (demo-video skill).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fillPlaceholder } from './pr-body-lib.mjs';
import { repoFromRemote } from './pr-cost-lib.mjs';

function fail(msg) {
  process.stderr.write(`pr-body: ${msg}\n`);
  process.exit(2);
}

const opts = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const key = argv[i];
  if (!['--pr', '--placeholder', '--value-file', '--repo'].includes(key)) fail(`unknown argument: ${key}`);
  const value = argv[++i];
  if (value === undefined) fail(`${key} needs a value`);
  opts[key.slice(2)] = value;
}
if (!/^[1-9][0-9]{0,8}$/.test(opts.pr ?? '')) fail('pass --pr <number>');
if (!opts.placeholder || !opts['value-file']) fail('pass --placeholder and --value-file');

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' });
const repo =
  opts.repo ?? repoFromRemote(execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }));
if (!repo) fail('cannot tell the repository; pass --repo owner/name');

const body = gh(['pr', 'view', opts.pr, '--repo', repo, '--json', 'body', '-q', '.body']);
let next;
try {
  next = fillPlaceholder(body, opts.placeholder, readFileSync(opts['value-file'], 'utf8'));
} catch (error) {
  fail(error.message);
}
const dir = mkdtempSync(join(tmpdir(), 'pr-body-'));
try {
  writeFileSync(join(dir, 'body.md'), next);
  gh(['pr', 'edit', opts.pr, '--repo', repo, '--body-file', join(dir, 'body.md')]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.stdout.write(`${repo}#${opts.pr}: ${opts.placeholder} filled\n`);
