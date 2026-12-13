// Run: node --test ".claude/skills/workflow-retro/scripts/*.test.mjs"
// End-to-end tests of the ledger write through the CLI. Each test builds a fresh temp folder with
// a git repository ("repo") and a folder outside it ("outside"), runs the CLI with the repository
// as cwd, and removes only that temp folder. Invariant under test: the CLI writes only to a
// regular .md file directly in docs/retros/ of the real git root, with no symlink anywhere on the
// path, so it can never reach a file outside the repository or an instruction file inside it.
//
// On the code before this test (existsSync + lstat, then writeFileSync 'wx' and appendFileSync),
// M1 wrote through the dangling symlink outside the repository: existsSync follows the link and
// returns false, 'wx' fails with EEXIST and is swallowed, and appendFileSync follows the link.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LEDGER_HEADER } from './retro-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, 'retro.mjs');
const PROJECT = join(HERE, 'fixtures', 'project');
const OUTSIDE_TEXT = 'outside file, must stay as it is\n';
const LEDGER = 'docs/retros/ledger.md';

/** A temp folder with repo/ (git init unless git is false) and outside/; removed after the test. */
function sandbox(t, { git = true } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'retro-ledger-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  const outside = join(base, 'outside');
  mkdirSync(repo);
  mkdirSync(outside);
  if (git) execFileSync('git', ['init', '-q'], { cwd: repo });
  return { base, repo, outside };
}

/** Creates the real docs/retros/ folder of the sandbox and returns its path. */
function retrosDir({ repo }) {
  const dir = join(repo, 'docs', 'retros');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function runLedger({ base, repo }, ledger) {
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: base };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  return spawnSync(process.execPath, [CLI, '--project-dir', PROJECT, '--session', 'sess-1', '--ledger', ledger, '--label', 'wf'], {
    cwd: repo,
    encoding: 'utf8',
    env,
  });
}

function assertRefused(r, pattern = /--ledger refused/) {
  assert.equal(r.status, 2, `expected a refusal, got status ${r.status}: ${r.stderr}`);
  assert.match(r.stderr, pattern);
  assert.equal(r.stdout, '', 'nothing printed after a refusal');
}

const rows = (text) => text.split('\n').filter((l) => /^\| \d{4}-\d{2}-\d{2} \|/.test(l));

test('M1: a dangling symlink at the ledger path pointing outside is refused', (t) => {
  const box = sandbox(t);
  const dest = join(box.outside, 'stolen.md');
  symlinkSync(dest, join(retrosDir(box), 'ledger.md'));
  assertRefused(runLedger(box, LEDGER), /is a symlink/);
  assert.equal(existsSync(dest), false, 'no file appeared at the symlink destination');
  assert.ok(lstatSync(join(box.repo, LEDGER)).isSymbolicLink());
});

test('M2: a symlink at the ledger path to an existing outside file is refused', (t) => {
  const box = sandbox(t);
  const dest = join(box.outside, 'existing.md');
  writeFileSync(dest, OUTSIDE_TEXT);
  symlinkSync(dest, join(retrosDir(box), 'ledger.md'));
  assertRefused(runLedger(box, LEDGER), /is a symlink/);
  assert.equal(readFileSync(dest, 'utf8'), OUTSIDE_TEXT);
});

test('M3: a symlink at the ledger path to an instruction file inside the repository is refused', (t) => {
  const box = sandbox(t);
  const dest = join(box.repo, 'AGENTS.md');
  writeFileSync(dest, OUTSIDE_TEXT);
  symlinkSync(dest, join(retrosDir(box), 'ledger.md'));
  assertRefused(runLedger(box, LEDGER), /is a symlink/);
  assert.equal(readFileSync(dest, 'utf8'), OUTSIDE_TEXT);
});

test('M4: a parent folder that is a symlink to an outside folder is refused', (t) => {
  const box = sandbox(t);
  symlinkSync(box.outside, join(box.repo, 'docs'));
  assertRefused(runLedger(box, LEDGER), /docs is a symlink/);
  assert.deepEqual(readdirSync(box.outside), []);
});

test('M5: a parent folder that is a dangling symlink is refused', (t) => {
  const box = sandbox(t);
  const dest = join(box.base, 'missing');
  symlinkSync(dest, join(box.repo, 'docs'));
  assertRefused(runLedger(box, LEDGER), /docs is a symlink/);
  assert.equal(existsSync(dest), false, 'the dangling target was not created');
});

test('M6: docs/retros itself as a symlink to an outside folder is refused', (t) => {
  const box = sandbox(t);
  mkdirSync(join(box.repo, 'docs'));
  symlinkSync(box.outside, join(box.repo, 'docs', 'retros'));
  assertRefused(runLedger(box, LEDGER), /retros is a symlink/);
  assert.deepEqual(readdirSync(box.outside), [], 'nothing was written outside');
});

test('M7: a folder named x.md at the ledger path is refused', (t) => {
  const box = sandbox(t);
  const dir = join(retrosDir(box), 'x.md');
  mkdirSync(dir);
  assertRefused(runLedger(box, 'docs/retros/x.md'), /not a regular file/);
  assert.deepEqual(readdirSync(dir), []);
});

test('M8: paths that escape the repository are refused', (t) => {
  const box = sandbox(t);
  const abs = join(box.outside, 'abs.md');
  for (const ledger of ['../x.md', abs, 'docs/../../x.md', 'docs/retros/../../../x.md']) {
    assertRefused(runLedger(box, ledger), /must be a \.md file directly in docs\/retros\//);
  }
  assert.equal(existsSync(join(box.base, 'x.md')), false);
  assert.equal(existsSync(abs), false);
  assert.equal(existsSync(join(box.repo, 'docs')), false);
});

test('M9: a ledger name that is not .md is refused', (t) => {
  const box = sandbox(t);
  assertRefused(runLedger(box, 'docs/retros/ledger.txt'), /must be a \.md file/);
  assert.equal(existsSync(join(box.repo, 'docs')), false);
});

test('M10: outside a git repository the ledger is refused, with no fallback to cwd', (t) => {
  const box = sandbox(t, { git: false });
  assertRefused(runLedger(box, LEDGER), /no git repository/);
  assert.deepEqual(readdirSync(box.repo), []);
});

test('M11: instruction files and any path outside docs/retros/ are refused and left unchanged', (t) => {
  const box = sandbox(t);
  const agents = join(box.repo, 'AGENTS.md');
  const agentDef = join(box.repo, '.claude', 'agents', 'x.md');
  mkdirSync(dirname(agentDef), { recursive: true });
  writeFileSync(agents, OUTSIDE_TEXT);
  writeFileSync(agentDef, OUTSIDE_TEXT);
  for (const ledger of ['AGENTS.md', '.claude/agents/x.md', 'docs/x.md', 'docs/retros/sub/x.md', 'ledger.md']) {
    assertRefused(runLedger(box, ledger), /must be a \.md file directly in docs\/retros\//);
  }
  assert.equal(readFileSync(agents, 'utf8'), OUTSIDE_TEXT);
  assert.equal(readFileSync(agentDef, 'utf8'), OUTSIDE_TEXT);
  assert.equal(existsSync(join(box.repo, 'docs')), false, 'no folder was created for a refused path');
  assert.equal(existsSync(join(box.repo, 'ledger.md')), false);
});

test('the first run writes the header and one line, the second appends one line only', (t) => {
  const box = sandbox(t);
  const file = join(box.repo, LEDGER);
  const first = runLedger(box, LEDGER);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /appended one line to docs\/retros\/ledger\.md/);
  const once = readFileSync(file, 'utf8');
  assert.ok(once.startsWith(LEDGER_HEADER));
  assert.equal(rows(once).length, 1);

  const second = runLedger(box, LEDGER);
  assert.equal(second.status, 0, second.stderr);
  const twice = readFileSync(file, 'utf8');
  assert.ok(twice.startsWith(once), 'the earlier content is kept');
  assert.equal(rows(twice).length, 2);
  assert.equal(twice.split('# Workflow retro ledger').length, 2, 'the header is written once');
});

test('a pre-existing empty ledger gets the header', (t) => {
  const box = sandbox(t);
  const file = join(retrosDir(box), 'ledger.md');
  writeFileSync(file, '');
  const r = runLedger(box, LEDGER);
  assert.equal(r.status, 0, r.stderr);
  const text = readFileSync(file, 'utf8');
  assert.ok(text.startsWith(LEDGER_HEADER));
  assert.equal(rows(text).length, 1);
});
