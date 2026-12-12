// Run: node --test ".claude/skills/pr-self-review/scripts/*.test.mjs"
// Every test works in its own throwaway git repository under the system temp folder.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const GATE = join(dirname(fileURLToPath(import.meta.url)), 'gate.mjs');
const { PR_SELF_REVIEW_OVERRIDE: _override, CLAUDE_PROJECT_DIR: _project, ...inherited } = process.env;
const ENV = {
  ...inherited,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};
const CONFIG = {
  buckets: { frontend: ['web/**'], backend: ['api/**'] },
  skip: ['**/*.lock'],
  mirrors: [['api/shared', 'web/shared']],
};

function git(repo, ...args) {
  return execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' });
}

function write(repo, path, content) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

function commit(repo, message) {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
}

/** A repository with a base commit on `main` and a feature branch with one backend change. */
function makeRepo(t) {
  const repo = mkdtempSync(join(tmpdir(), 'pr-self-review-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q', '-b', 'main');
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify(CONFIG));
  write(repo, 'api/src/a.ts', 'export const a = 1;\n');
  commit(repo, 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  write(repo, 'api/src/a.ts', 'export const a = 2;\n');
  commit(repo, 'change');
  return repo;
}

function gate(repo, args, input, env = ENV) {
  return spawnSync(process.execPath, [GATE, ...args], { cwd: repo, env, input, encoding: 'utf8' });
}

function scope(repo, target = 'head') {
  const result = gate(repo, ['scope', '--target', target]);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

/** Runs the hook as the harness would: the tool call arrives as JSON on stdin. */
function hook(repo, command, extraEnv = {}) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo });
  return gate(repo, ['hook'], input, { ...ENV, CLAUDE_PROJECT_DIR: repo, ...extraEnv });
}

function record(repo, review) {
  const file = join(repo, '.git', 'review-input.json');
  writeFileSync(file, JSON.stringify(review));
  return gate(repo, ['record', file]);
}

function passingReview(repo, target = 'head', findings = []) {
  return { target, fingerprint: scope(repo, target).fingerprint, checks: [{ name: 'typecheck', status: 'pass' }], findings };
}

const CRITICAL = {
  severity: 'critical',
  file: 'api/src/a.ts',
  line: 1,
  rule: 'SQL built from request input',
  skill: 'security',
  evidence: 'sql.raw(sortBy)',
};

test('scope lists the changed files with their buckets and separates the two targets', (t) => {
  const repo = makeRepo(t);
  write(repo, 'web/src/New.tsx', 'export const New = () => null;\n');
  const head = scope(repo, 'head');
  assert.deepEqual(head.files.map((file) => file.path), ['api/src/a.ts']);
  assert.equal(head.files[0].bucket, 'backend');
  assert.equal(head.uncommitted, true);
  const worktree = scope(repo, 'worktree');
  assert.deepEqual(worktree.buckets.frontend, ['web/src/New.tsx']);
  assert.notEqual(worktree.fingerprint, head.fingerprint);
});

test('the hook blocks a push when no self-review is recorded', (t) => {
  const repo = makeRepo(t);
  const result = hook(repo, 'git push -u origin feat/x');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /No self-review is recorded/);
});

test('the hook lets unguarded commands through', (t) => {
  const repo = makeRepo(t);
  assert.equal(hook(repo, 'git status').status, 0);
  assert.equal(hook(repo, 'git stash push -m wip').status, 0);
});

test('the hook blocks a tool call it cannot read (it used to let it through)', (t) => {
  const repo = makeRepo(t);
  assert.equal(gate(repo, ['hook'], JSON.stringify({ tool_name: 'Bash', tool_input: {} })).status, 2);
  assert.equal(gate(repo, ['hook'], 'not json').status, 2);
});

test('a broken verdict file or a broken config keeps the gate closed', (t) => {
  const repo = makeRepo(t);
  assert.equal(record(repo, passingReview(repo)).status, 0);
  writeFileSync(join(repo, '.claude', '.pr-self-review.json'), '{ not json');
  assert.equal(hook(repo, 'git push').status, 2);

  const second = makeRepo(t);
  assert.equal(record(second, passingReview(second)).status, 0);
  writeFileSync(join(second, '.claude', 'pr-self-review.config.json'), '{ not json');
  const result = hook(second, 'git push');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /could not read the change/);
});

test('a recorded pass opens the gate until the committed change is different', (t) => {
  const repo = makeRepo(t);
  const recorded = record(repo, passingReview(repo));
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.match(recorded.stdout, /PASS/);
  assert.equal(hook(repo, 'gh pr create --base main').status, 0);

  write(repo, 'api/src/b.ts', 'export const b = 1;\n');
  commit(repo, 'more');
  const result = hook(repo, 'gh pr create --base main');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /changed since/);
});

test('one critical finding records BLOCKED and keeps the gate closed', (t) => {
  const repo = makeRepo(t);
  const recorded = record(repo, passingReview(repo, 'head', [CRITICAL]));
  assert.match(recorded.stdout, /BLOCKED/);
  const result = hook(repo, 'git push');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /1 critical/);
});

test('a working tree reviewed and then committed unchanged passes the gate', (t) => {
  const repo = makeRepo(t);
  write(repo, 'api/src/c.ts', 'export const c = 1;\n');
  assert.equal(record(repo, passingReview(repo, 'worktree')).status, 0);
  assert.equal(hook(repo, 'git push').status, 2, 'the uncommitted file is not in HEAD yet');
  commit(repo, 'add c');
  assert.equal(hook(repo, 'git push').status, 0);
});

test('record refuses a review whose fingerprint no longer matches the tree', (t) => {
  const repo = makeRepo(t);
  const review = passingReview(repo);
  write(repo, 'api/src/d.ts', 'export const d = 1;\n');
  commit(repo, 'late change');
  const result = record(repo, review);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /changed during the review/);
});

test('record refuses a critical finding without evidence', (t) => {
  const repo = makeRepo(t);
  const result = record(repo, passingReview(repo, 'head', [{ ...CRITICAL, evidence: '' }]));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /quoted evidence/);
});

test('an override with a reason opens the gate and is logged', (t) => {
  const repo = makeRepo(t);
  assert.equal(hook(repo, 'PR_SELF_REVIEW_OVERRIDE="hotfix" git push').status, 0);
  assert.equal(hook(repo, 'gh pr create --fill', { PR_SELF_REVIEW_OVERRIDE: 'owner said so' }).status, 0);
  assert.equal(hook(repo, 'git push --no-verify').status, 0);
  const log = readFileSync(join(repo, '.claude', '.pr-self-review.log'), 'utf8');
  assert.match(log, /hotfix/);
  assert.match(log, /owner said so/);
  assert.match(log, /--no-verify/);
  assert.equal(log.trim().split('\n').length, 3);
  assert.equal(hook(repo, 'PR_SELF_REVIEW_OVERRIDE= git push').status, 2);
  assert.equal(hook(repo, 'git commit --no-verify -m x && git push').status, 2);
});

test('the verdict file is never part of the reviewed change', (t) => {
  const repo = makeRepo(t);
  assert.equal(record(repo, passingReview(repo, 'worktree')).status, 0);
  const paths = scope(repo, 'worktree').files.map((file) => file.path);
  assert.ok(!paths.includes('.claude/.pr-self-review.json'), paths.join(', '));
  assert.equal(record(repo, passingReview(repo, 'worktree')).status, 0, 'recording twice keeps the fingerprint');
});

test('a documentation-only branch passes without a review', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'pr-self-review-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q', '-b', 'main');
  write(repo, 'README.md', '# a\n');
  commit(repo, 'base');
  git(repo, 'checkout', '-q', '-b', 'docs/x');
  write(repo, 'README.md', '# b\n');
  commit(repo, 'docs');
  assert.equal(hook(repo, 'git push').status, 0);
});

test('a mirrored file changed on one side only blocks the verdict', (t) => {
  const repo = makeRepo(t);
  write(repo, 'api/shared/contract.ts', 'export type A = 1;\n');
  write(repo, 'web/shared/contract.ts', 'export type A = 2;\n');
  commit(repo, 'drift');
  assert.deepEqual(scope(repo).mirrorDrift, [['api/shared/contract.ts', 'web/shared/contract.ts']]);
  const recorded = record(repo, passingReview(repo));
  assert.match(recorded.stdout, /BLOCKED/);
  assert.match(recorded.stdout, /mirrored copies/);
});

test('check reports the gate state with its exit code', (t) => {
  const repo = makeRepo(t);
  assert.equal(gate(repo, ['check']).status, 1);
  record(repo, passingReview(repo));
  assert.equal(gate(repo, ['check']).status, 0);
});

const WARNING = { severity: 'warning', file: 'api/src/a.ts', line: 1, rule: 'r', skill: 's', evidence: 'e' };

test('after a recorded review, scope asks to review only the files that changed since', (t) => {
  const repo = makeRepo(t);
  write(repo, 'web/src/New.tsx', 'export const New = () => null;\n');
  commit(repo, 'frontend');
  const first = scope(repo);
  assert.equal(first.review.mode, 'full');
  assert.deepEqual(first.review.files, ['api/src/a.ts', 'web/src/New.tsx']);
  assert.equal(record(repo, passingReview(repo)).status, 0);
  assert.deepEqual(scope(repo).review.files, []);

  write(repo, 'web/src/New.tsx', 'export const New = () => 1;\n');
  commit(repo, 'fix');
  const second = scope(repo);
  assert.equal(second.review.mode, 'incremental');
  assert.deepEqual(second.review.files, ['web/src/New.tsx']);
  assert.deepEqual(second.review.buckets, { frontend: ['web/src/New.tsx'] });
  assert.equal(second.files.length, 2, 'the whole change is still listed and fingerprinted');
});

test('an incremental record carries the findings of untouched files, so an old critical still blocks', (t) => {
  const repo = makeRepo(t);
  write(repo, 'web/src/New.tsx', 'export const New = () => null;\n');
  commit(repo, 'frontend');
  assert.match(record(repo, passingReview(repo, 'head', [CRITICAL, { ...WARNING, file: 'web/src/New.tsx' }])).stdout, /BLOCKED/);

  write(repo, 'web/src/New.tsx', 'export const New = () => 1;\n');
  commit(repo, 'fix the frontend only');
  const still = record(repo, passingReview(repo));
  assert.match(still.stdout, /BLOCKED \(1 critical, 0 warning/);
  assert.match(still.stdout, /1 of 2 changed files/);

  write(repo, 'api/src/a.ts', 'export const a = 3;\n');
  commit(repo, 'fix the critical');
  const fixed = record(repo, passingReview(repo, 'head', [WARNING]));
  assert.match(fixed.stdout, /PASS \(0 critical, 1 warning/);
  assert.equal(hook(repo, 'git push').status, 0);
});

test('a record with a failed check does not mark the files as reviewed', (t) => {
  const repo = makeRepo(t);
  write(repo, 'api/src/b.ts', 'export const b = 1;\n');
  commit(repo, 'second file');
  const failed = { ...passingReview(repo), checks: [{ name: 'typecheck', status: 'fail' }] };
  assert.match(record(repo, failed).stdout, /BLOCKED/);
  write(repo, 'api/src/a.ts', 'export const a = 3;\n');
  commit(repo, 'fix the type error');
  const next = scope(repo).review;
  assert.equal(next.mode, 'full');
  assert.deepEqual(next.files, ['api/src/a.ts', 'api/src/b.ts']);

  assert.equal(record(repo, passingReview(repo)).status, 0);
  write(repo, 'api/src/b.ts', 'export const b = 2;\n');
  commit(repo, 'break a check');
  assert.match(record(repo, { ...passingReview(repo), checks: [{ name: 'typecheck', status: 'fail' }] }).stdout, /BLOCKED/);
  assert.deepEqual(scope(repo).review.files, ['api/src/b.ts'], 'the file changed since the last real review is still to review');
});

test('record refuses a critical finding on a path that scope did not print', (t) => {
  const repo = makeRepo(t);
  const result = record(repo, passingReview(repo, 'head', [{ ...CRITICAL, file: './api/src/a.ts' }]));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /as "scope" prints it/);
});

test('a changed instruction file sends its whole folder back to review; a changed config sends everything', (t) => {
  const repo = makeRepo(t);
  write(repo, 'web/src/New.tsx', 'export const New = () => null;\n');
  commit(repo, 'frontend');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  write(repo, 'api/AGENTS.md', '# rules\n');
  commit(repo, 'rules');
  assert.deepEqual(scope(repo).review.files, ['api/AGENTS.md', 'api/src/a.ts']);
  assert.equal(record(repo, passingReview(repo)).status, 0);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify({ ...CONFIG, skip: [] }));
  commit(repo, 'config');
  const result = scope(repo).review;
  assert.equal(result.mode, 'full');
  assert.equal(result.files.length, 4);
});

test('a verdict recorded by an older version is rebuilt from its commit', (t) => {
  const repo = makeRepo(t);
  assert.equal(record(repo, passingReview(repo)).status, 0);
  const file = join(repo, '.claude', '.pr-self-review.json');
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  const { files: _files, findings: _findings, mergeBase: _mergeBase, review: _review, ...old } = stored;
  writeFileSync(file, JSON.stringify({ ...old, version: 1 }));
  write(repo, 'api/src/b.ts', 'export const b = 1;\n');
  commit(repo, 'more');
  const result = scope(repo).review;
  assert.equal(result.mode, 'incremental');
  assert.deepEqual(result.files, ['api/src/b.ts']);
});

test('a symbolic link has the same fingerprint on disk and in the commit', (t) => {
  const repo = makeRepo(t);
  symlinkSync('a.ts', join(repo, 'api/src/link.ts'));
  commit(repo, 'link');
  const result = scope(repo, 'worktree');
  assert.equal(result.uncommitted, false);
  assert.equal(result.fingerprint, result.committed);
});

test('reading the gate state does not create the state folder', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'pr-self-review-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q', '-b', 'main');
  write(repo, 'a.ts', 'export const a = 1;\n');
  commit(repo, 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  write(repo, 'a.ts', 'export const a = 2;\n');
  commit(repo, 'change');
  assert.equal(hook(repo, 'git push').status, 2);
  assert.equal(existsSync(join(repo, '.claude')), false);
});

test('a UI change needs a recorded demo scenario before a push or a pull request', (t) => {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify({ ...CONFIG, demo: { requiredFor: ['web/src/**'] } }));
  write(repo, 'web/src/view.tsx', 'export const view = 1;\n');
  commit(repo, 'ui');
  assert.equal(record(repo, passingReview(repo)).status, 0);

  const missing = hook(repo, 'git push -u origin feat/x');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /docs\/demos\/feat-x\.md does not exist/);
  assert.match(missing.stderr, /demo-video skill/);

  write(repo, 'docs/demos/feat-x.md', '# Demo\n\n## Video 1 — View\n\n**Status:** ⏳ not recorded\n');
  commit(repo, 'scenario');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  const pending = hook(repo, 'gh pr create --base main');
  assert.equal(pending.status, 2);
  assert.match(pending.stderr, /Video 1 \(⏳ not recorded\)/);

  write(repo, 'docs/demos/feat-x.md', '# Demo\n\n## Video 1 — View\n\n**Status:** ✅ recorded 2026-12-02 · [v.mp4](v.mp4) · 40 s\n');
  commit(repo, 'recorded');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  assert.equal(hook(repo, 'gh pr create --base main').status, 0);
});

test('a branch without a UI change needs no demo', (t) => {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify({ ...CONFIG, demo: { requiredFor: ['web/src/**'] } }));
  commit(repo, 'config');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  assert.equal(hook(repo, 'git push').status, 0);
});

const RECORDED = '# Demo\n\n## Video 1 — View\n\n**Status:** ✅ recorded 2026-12-02 · [v.mp4](v.mp4) · 40 s\n';
const PENDING = '# Demo\n\n## Video 1 — View\n\n**Status:** ⏳ not recorded\n';
const DEMO_CONFIG = { ...CONFIG, demo: { requiredFor: ['web/src/**'] } };

/** A UI branch with its scenario committed, reviewed and recorded. */
function makeDemoRepo(t, scenario = PENDING, config = DEMO_CONFIG) {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify(config));
  write(repo, 'web/src/view.tsx', 'export const view = 1;\n');
  write(repo, 'docs/demos/feat-x.md', scenario);
  commit(repo, 'ui and scenario');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  return repo;
}

function check(repo) {
  return gate(repo, ['check']);
}

test('recording the video (the scenario status changes, committed) keeps the verdict valid', (t) => {
  const repo = makeDemoRepo(t);
  assert.match(check(repo).stdout, /CLOSED: .*Video 1/);
  write(repo, 'docs/demos/feat-x.md', RECORDED);
  commit(repo, 'recorded');
  const result = check(repo);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^OPEN/);
  const worktree = scope(repo, 'worktree');
  assert.equal(worktree.fingerprint, worktree.committed);
});

test('a scenario that is still "not recorded" keeps the gate closed for the demo, not as stale', (t) => {
  const repo = makeDemoRepo(t);
  const result = check(repo);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Video 1 \(⏳ not recorded\)/);
  assert.doesNotMatch(result.stdout, /commit it/);
});

test('a scenario changed together with a source file is stale', (t) => {
  const repo = makeDemoRepo(t, RECORDED);
  assert.equal(check(repo).status, 0);
  write(repo, 'docs/demos/feat-x.md', `${RECORDED}\nmore\n`);
  write(repo, 'web/src/view.tsx', 'export const view = 2;\n');
  commit(repo, 'both');
  const result = check(repo);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /Video 1/);
});

test('another scenario or any other markdown file still makes the verdict stale', (t) => {
  const repo = makeDemoRepo(t, RECORDED);
  assert.equal(check(repo).status, 0);
  write(repo, 'docs/demos/other-branch.md', RECORDED);
  commit(repo, 'other scenario');
  assert.equal(check(repo).status, 1);

  const second = makeDemoRepo(t, RECORDED);
  write(second, 'docs/notes.md', '# notes\n');
  commit(second, 'notes');
  assert.equal(check(second).status, 1);
});

test('without a demo config nothing is left out of the fingerprint', (t) => {
  const repo = makeDemoRepo(t, RECORDED, CONFIG);
  assert.equal(check(repo).status, 0);
  write(repo, 'docs/demos/feat-x.md', `${RECORDED}\nmore\n`);
  commit(repo, 'scenario edit');
  assert.equal(check(repo).status, 1);
});

test('on a detached HEAD nothing is left out of the fingerprint', (t) => {
  const repo = makeDemoRepo(t, RECORDED);
  const before = scope(repo, 'head').fingerprint;
  git(repo, 'checkout', '-q', '--detach');
  assert.notEqual(scope(repo, 'head').fingerprint, before);
});

test('a scenario that is a symbolic link is not exempt', (t) => {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify(DEMO_CONFIG));
  write(repo, 'web/src/view.tsx', 'export const view = 1;\n');
  mkdirSync(join(repo, 'docs/demos'), { recursive: true });
  symlinkSync('../real-1.md', join(repo, 'docs/demos/feat-x.md'));
  commit(repo, 'link scenario');
  const before = scope(repo, 'head').fingerprint;
  const beforeWorktree = scope(repo, 'worktree').fingerprint;
  rmSync(join(repo, 'docs/demos/feat-x.md'));
  symlinkSync('../real-2.md', join(repo, 'docs/demos/feat-x.md'));
  assert.notEqual(scope(repo, 'worktree').fingerprint, beforeWorktree);
  commit(repo, 'retarget link');
  assert.notEqual(scope(repo, 'head').fingerprint, before);
});

test('an untracked recorded scenario does not open the gate until it is committed', (t) => {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify(DEMO_CONFIG));
  write(repo, 'web/src/view.tsx', 'export const view = 1;\n');
  commit(repo, 'ui');
  write(repo, 'docs/demos/feat-x.md', RECORDED);
  assert.equal(record(repo, passingReview(repo, 'worktree')).status, 0);
  const closed = check(repo);
  assert.equal(closed.status, 1);
  assert.match(closed.stdout, /does not exist/);
  assert.match(closed.stdout, /exists on disk, but its committed copy is missing: commit it/);
  commit(repo, 'scenario');
  assert.match(check(repo).stdout, /^OPEN/);
});

test('a scenario committed as "not recorded" but recorded only on disk keeps the gate closed', (t) => {
  const repo = makeDemoRepo(t);
  write(repo, 'docs/demos/feat-x.md', RECORDED);
  const closed = check(repo);
  assert.equal(closed.status, 1);
  assert.match(closed.stdout, /Video 1 \(⏳ not recorded\)/);
  assert.match(closed.stdout, /its committed copy differs: commit it/);
});

/** A branch that changes `paths` (and nothing else), reviewed, with no scenario at all. */
function makeTouchRepo(t, paths, config = DEMO_CONFIG) {
  const repo = makeRepo(t);
  write(repo, '.claude/pr-self-review.config.json', JSON.stringify(config));
  for (const path of paths) write(repo, path, 'export const v = 1;\n');
  commit(repo, 'touch');
  assert.equal(record(repo, passingReview(repo)).status, 0);
  return repo;
}

const EXCEPT_CONFIG = {
  ...CONFIG,
  demo: { requiredFor: ['web/src/**'], exceptFor: ['**/*.test.ts', '**/*.test.tsx', 'web/src/test/**'] },
};

test('a change that touches only test files needs no video', (t) => {
  assert.match(check(makeTouchRepo(t, ['web/src/View.test.tsx'], EXCEPT_CONFIG)).stdout, /^OPEN/);
  assert.match(check(makeTouchRepo(t, ['web/src/test/fixture.ts'], EXCEPT_CONFIG)).stdout, /^OPEN/);
});

test('a test file next to a component, or a name that only looks like a test, needs a video', (t) => {
  for (const paths of [
    ['web/src/View.test.tsx', 'web/src/View.tsx'],
    ['web/src/app/latest.ts'],
    ['web/src/contest.tsx'],
  ]) {
    const result = check(makeTouchRepo(t, paths, EXCEPT_CONFIG));
    assert.equal(result.status, 1, paths.join());
    assert.match(result.stdout, /does not exist/);
  }
});

test('without exceptFor a test file under requiredFor still needs a video', (t) => {
  assert.equal(check(makeTouchRepo(t, ['web/src/View.test.tsx'])).status, 1);
});
