// Run: node --test .claude/hooks/push-test-gate.test.mjs
// The push test gate runs the server unit suite before a `git push` and denies the push when a
// test fails. Every test works in a throwaway git repository under the temp dir, with a fake
// `server/node_modules/.bin/vitest`; no real push and no real test run happens here.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { childEnvironment, decide, runnerArgs } from './push-test-gate.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'push-test-gate.mjs');
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const HOSTILE_TITLE = 'HOSTILE-TITLE $(touch pwned) `id`';
const PASS = "fs.writeFileSync(out, JSON.stringify({ success: true, numFailedTests: 0, testResults: [] })); process.exit(0);";
const FAIL = `fs.writeFileSync(out, JSON.stringify({
  success: false, numFailedTests: 2,
  testResults: [
    { name: process.cwd() + '/test/scoring.test.ts', status: 'failed',
      assertionResults: [{ title: ${JSON.stringify(HOSTILE_TITLE)}, status: 'failed', failureMessages: ['SECRET-ASSERTION'] }] },
    { name: process.cwd() + '/test/evil$(x).test.ts', status: 'failed', assertionResults: [] },
    { name: process.cwd() + '/test/ok.test.ts', status: 'passed', assertionResults: [] },
  ],
})); console.log('SECRET-OUTPUT'); process.exit(1);`;

function run(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function commitAll(dir, message) {
  run(dir, 'add', '-A');
  run(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', message);
}

/** A repository with origin/main at the first commit and one code commit on a feature branch. */
function makeRepo(t, { body = PASS, docsOnly = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'push-test-gate-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  run(dir, 'init', '-q', '-b', 'feat/x');
  mkdirSync(join(dir, 'server', 'src'), { recursive: true });
  writeFileSync(join(dir, '.gitignore'), 'node_modules\nseen.json\n');
  writeFileSync(join(dir, 'README.md'), 'base\n');
  writeFileSync(join(dir, 'server', 'src', 'a.ts'), 'export const a = 1;\n');
  commitAll(dir, 'base');
  run(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (docsOnly) writeFileSync(join(dir, 'README.md'), 'changed\n');
  else writeFileSync(join(dir, 'server', 'src', 'a.ts'), 'export const a = 2;\n');
  commitAll(dir, 'change');
  installFake(dir, body);
  return dir;
}

function installFake(dir, body) {
  const bin = join(dir, 'server', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const out = process.argv.find((a) => a.startsWith('--outputFile=')).slice('--outputFile='.length);
fs.writeFileSync('seen.json', JSON.stringify({ args: process.argv.slice(2), env: process.env }));
${body}
`;
  writeFileSync(join(bin, 'vitest'), script, { mode: 0o755 });
}

const seen = (dir) => JSON.parse(readFileSync(join(dir, 'server', 'seen.json'), 'utf8'));

function payload(cwd, command, toolName = 'Bash') {
  return JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: toolName, tool_input: { command }, cwd });
}

const logOf = (dir) => {
  const file = join(dir, '.git', 'push-test-gate.log');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

test('a passing suite lets the push through, and the command is the fixed one', async (t) => {
  const dir = makeRepo(t);
  const decision = await decide(payload(dir, 'git push origin feat/x'));
  assert.deepEqual(decision, { allow: true });
  const { args } = seen(dir);
  assert.deepEqual(args.slice(0, 4), ['run', '--exclude', '**/*.it.test.ts', '--reporter=json']);
  assert.match(args[4], /^--outputFile=.+report\.json$/);
  assert.equal(args.length, 5);
  assert.deepEqual(runnerArgs('/x/report.json').slice(0, 4), args.slice(0, 4));
  assert.equal(logOf(dir), '');
});

test('a failing suite denies the push with a count and a clean file name, and logs it', async (t) => {
  const dir = makeRepo(t, { body: FAIL });
  const decision = await decide(payload(dir, 'git push'));
  assert.ok(decision.deny);
  assert.match(decision.deny, /2 failed test/);
  assert.match(decision.deny, /test\/scoring\.test\.ts/);
  for (const leak of ['HOSTILE-TITLE', 'SECRET-ASSERTION', 'SECRET-OUTPUT', 'evil', 'pwned']) {
    assert.ok(!decision.deny.includes(leak), `the reason must not hold ${leak}`);
  }
  assert.match(logOf(dir), / failed failed=2 files=1\n$/);
});

test('a run that crashes once is repeated and passes', async (t) => {
  const state = join(tmpdir(), `push-test-gate-state-${process.pid}-${Date.now()}`);
  t.after(() => rmSync(state, { force: true }));
  const body = `if (!fs.existsSync(${JSON.stringify(state)})) { fs.writeFileSync(${JSON.stringify(state)}, '1'); process.exit(1); }\n${PASS}`;
  const dir = makeRepo(t, { body });
  assert.deepEqual(await decide(payload(dir, 'git push')), { allow: true });
  assert.ok(existsSync(state));
});

test('a run that crashes twice denies and says that no test failed', async (t) => {
  const dir = makeRepo(t, { body: 'process.exit(1);' });
  const decision = await decide(payload(dir, 'git push'));
  assert.match(decision.deny, /No test failed; the runner did not finish/);
  assert.match(logOf(dir), / unfinished crash\n$/);
});

test('a passing report with exit code 1 is unfinished: repeated once, then denied, never a pass', async (t) => {
  const counter = join(tmpdir(), `push-test-gate-count-${process.pid}-${Date.now()}`);
  t.after(() => rmSync(counter, { force: true }));
  const body = `fs.appendFileSync(${JSON.stringify(counter)}, 'x');\n${PASS.replace('process.exit(0)', 'process.exit(1)')}`;
  const dir = makeRepo(t, { body });
  const decision = await decide(payload(dir, 'git push'));
  assert.ok(decision.deny, 'a green report with a non-zero exit must not let the push through');
  assert.match(decision.deny, /No test failed; the runner did not finish/);
  assert.equal(readFileSync(counter, 'utf8'), 'xx', 'the runner ran exactly twice');
  assert.match(logOf(dir), / unfinished crash\n$/);
});

test('a run over the limit is killed, repeated once and then denied', async (t) => {
  const dir = makeRepo(t, { body: 'setInterval(() => {}, 1000);' });
  const started = Date.now();
  const decision = await decide(payload(dir, 'git push'), { limitMs: 300 });
  assert.match(decision.deny, /did not finish \(over 0 s\), twice|did not finish \(over \d+ s\)/);
  assert.ok(Date.now() - started < 10_000);
  assert.match(logOf(dir), / unfinished timeout\n$/);
});

test('a missing runner denies with the install command', async (t) => {
  const dir = makeRepo(t);
  rmSync(join(dir, 'server', 'node_modules'), { recursive: true });
  const decision = await decide(payload(dir, 'git push'));
  assert.match(decision.deny, /pnpm install --frozen-lockfile/);
});

test('commands that are not a push run no tests', async (t) => {
  const dir = makeRepo(t, { body: FAIL });
  for (const command of ['git status', 'gh pr create --fill', 'git commit -m "fix git push hook"', 'echo "git push"']) {
    assert.deepEqual(await decide(payload(dir, command)), { allow: true }, command);
  }
  assert.deepEqual(await decide(payload(dir, 'ls', 'Read')), { allow: true });
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')), 'the runner was never started');
});

const ALONE = /alone from the root of the checkout/;

test('a chained push or any other wrapper is denied without a run', async (t) => {
  const dir = makeRepo(t);
  const commands = [
    'echo hi && git push origin feat/x',
    'git push origin feat/x; echo done',
    'git commit -m "fix" && git push origin feat/x',
    'git commit -am wip && git push',
    'pushd ../other && git push',
    '(cd ../other; git push)',
    'git push origin feat/x | cat',
    'FOO=1 git push',
    'git push $(echo origin)',
    'git push "origin"',
    'git push\ngit status',
    'git -C ../other push',
    'cd ../other && git push',
    'git --git-dir=/x/.git push',
    'git --work-tree=/x push',
    'GIT_DIR=/x git push',
  ];
  for (const command of commands) assert.match((await decide(payload(dir, command))).deny ?? '', ALONE, command);
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')), 'the runner was never started');
});

test('only a push of the current branch is allowed', async (t) => {
  const dir = makeRepo(t);
  const allowed = [
    'git push',
    'git push origin',
    'git push origin HEAD',
    'git push origin feat/x',
    'git push -u origin feat/x',
    'git push --set-upstream origin HEAD',
    'git push origin feat/x:feat/x',
    'git push origin HEAD:feat/x',
    'git push -q origin feat/x',
  ];
  for (const command of allowed) assert.deepEqual(await decide(payload(dir, command)), { allow: true }, command);
  rmSync(join(dir, 'server', 'seen.json'));
  const denied = [
    'git push --all',
    'git push --mirror',
    'git push --mir',
    'git push --tags',
    'git push --delete origin feat/x',
    'git push -d origin feat/x',
    'git push --force',
    'git push -f origin feat/x',
    'git push --force-with-lease origin feat/x',
    'git push --no-verify origin feat/x',
    'git push origin feat/x --tags',
    'git push origin main',
    'git push origin +feat/x:feat/x',
    'git push origin +feat/x',
    'git push origin :feat/x',
    'git push origin feat/x:main',
    'git push origin main:feat/x',
    'git push origin HEAD:main',
    'git push origin feat/x:refs/heads/feat/x',
    'git push origin feat/x extra',
    'git push https://example.com/r.git',
    'git push -- origin feat/x',
  ];
  for (const command of denied) assert.match((await decide(payload(dir, command))).deny ?? '', ALONE, command);
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')), 'the runner was never started');
});

test('a rename from .ts to .md is not a docs-only change', async (t) => {
  const dir = makeRepo(t, { body: FAIL, docsOnly: true });
  run(dir, 'mv', 'server/src/a.ts', 'server/src/a.md');
  commitAll(dir, 'rename');
  assert.match((await decide(payload(dir, 'git push'))).deny, /failed test/);
});

test('a branch with only .md changes passes without tests', async (t) => {
  const dir = makeRepo(t, { body: FAIL, docsOnly: true });
  assert.deepEqual(await decide(payload(dir, 'git push')), { allow: true });
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')));
});

test('uncommitted or untracked files in a tested folder deny without a run', async (t) => {
  const dir = makeRepo(t);
  writeFileSync(join(dir, 'server', 'src', 'a.ts'), 'export const a = 3;\n');
  assert.match((await decide(payload(dir, 'git push'))).deny, /Commit first: 1 /);
  run(dir, 'checkout', '--', 'server/src/a.ts');
  mkdirSync(join(dir, 'reviewer-core'), { recursive: true });
  writeFileSync(join(dir, 'reviewer-core', 'new.ts'), 'export {};\n');
  assert.match((await decide(payload(dir, 'git push'))).deny, /Commit first: 1 /);
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')));
  assert.match(logOf(dir), / dirty files=1\n/);
});

test('uncommitted files outside the tested folders do not matter', async (t) => {
  const dir = makeRepo(t);
  writeFileSync(join(dir, 'notes.txt'), 'x\n');
  assert.deepEqual(await decide(payload(dir, 'git push')), { allow: true });
});

test('an unreadable call is denied, a non-shell tool is not', async () => {
  for (const stdin of ['not json', '[]', '{}', JSON.stringify({ tool_name: 'Bash', tool_input: {} })]) {
    assert.match((await decide(stdin)).deny, /^Blocked by the push test gate/, stdin);
  }
  assert.deepEqual(await decide(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: '/x' } })), { allow: true });
});

test('a push without a usable working folder is denied', async (t) => {
  assert.match((await decide(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' } }))).deny, /no working folder/);
  const folder = mkdtempSync(join(tmpdir(), 'push-test-gate-nogit-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  assert.match((await decide(payload(folder, 'git push'))).deny, /cannot find the git checkout/);
});

test('a hostile branch name changes neither the arguments nor the reason', async (t) => {
  const dir = makeRepo(t, { body: FAIL });
  const plain = await decide(payload(dir, 'git push origin feat/x'));
  const argsPlain = seen(dir).args.slice(0, 4);
  rmSync(join(dir, 'server', 'seen.json'));
  const hostile = await decide(payload(dir, "git push origin '$(touch pwned) --reporter=evil `id`'"));
  assert.ok(!existsSync(join(dir, 'server', 'seen.json')), 'the hostile line starts no run');
  assert.match(hostile.deny, ALONE);
  assert.equal(argsPlain.length, 4);
  assert.ok(!existsSync(join(dir, 'server', 'pwned')) && !existsSync(join(dir, 'pwned')));
});

test('a secret in the parent environment reaches neither the child nor the reason', (t) => {
  const dir = makeRepo(t, { body: FAIL });
  const secret = 'sk-live-0123456789';
  const result = spawnSync(process.execPath, [HOOK], {
    input: payload(dir, 'git push'),
    encoding: 'utf8',
    env: { ...process.env, ANTHROPIC_API_KEY: secret, EXTRA_TOKEN: secret },
  });
  assert.equal(result.status, 0);
  const out = JSON.parse(result.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(!result.stdout.includes(secret));
  const env = seen(dir).env;
  assert.deepEqual(Object.keys(env).filter((name) => !['PATH', 'HOME', 'TMPDIR', 'LANG', 'CI', '__CF_USER_TEXT_ENCODING'].includes(name)), []);
  assert.equal(env.CI, '1');
  assert.ok(!JSON.stringify(env).includes(secret));
});

test('childEnvironment keeps five variables and nothing else', () => {
  assert.deepEqual(childEnvironment({ PATH: '/p', HOME: '/h', TMPDIR: '/t', LANG: 'C', NODE_OPTIONS: '--x', KEY: 'k' }), {
    CI: '1',
    PATH: '/p',
    HOME: '/h',
    TMPDIR: '/t',
    LANG: 'C',
  });
});

test('as a process: a pass prints nothing, a missing git fails closed', (t) => {
  const dir = makeRepo(t);
  const ok = spawnSync(process.execPath, [HOOK], { input: payload(dir, 'git push'), encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '');
  const broken = spawnSync(process.execPath, [HOOK], { input: payload(dir, 'git push'), encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
  assert.match(JSON.parse(broken.stdout).hookSpecificOutput.permissionDecisionReason, /cannot find the git checkout/);
});
