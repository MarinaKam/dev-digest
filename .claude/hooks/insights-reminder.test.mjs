// Run: node --test .claude/hooks/insights-reminder.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contextFor } from './insights-reminder.mjs';

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

/** A repository on a feature branch; `commit(...paths)` writes and commits these files. */
function makeRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'insights-reminder-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid', ...args], { cwd: dir, env: ENV });
  let n = 0;
  const commit = (...paths) => {
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), `${n++}\n`);
    }
    git('add', '.');
    git('commit', '-q', '-m', 'x');
  };
  git('init', '-q', '-b', 'main');
  commit('server/INSIGHTS.md', 'client/INSIGHTS.md');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  git('checkout', '-q', '-b', 'feat/x');
  return { dir, commit };
}

const call = (command, cwd) => JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } });
const reminder = (command, cwd) => contextFor(call(command, cwd))?.hookSpecificOutput.additionalContext ?? null;

test('a commit with code and no insight on the branch gets a reminder that names the file', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/a.ts');
  const text = reminder('git commit -m "fix: x"', dir);
  assert.match(text, /server\/INSIGHTS\.md/);
  assert.doesNotMatch(text, /client\/INSIGHTS\.md/);
  assert.match(text, /engineering-insights/);
});

test('once the branch holds an entry for the module, it stays quiet', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/a.ts', 'server/INSIGHTS.md');
  assert.equal(reminder('git commit -m x', dir), null);
  commit('server/src/b.ts');
  assert.equal(reminder('git commit -m x', dir), null);
  commit('client/src/a.tsx');
  assert.match(reminder('git commit -m x', dir), /client\/INSIGHTS\.md/);
});

test('the deepest module wins', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/modules/repo-intel/a.ts');
  const text = reminder('git commit -m x', dir);
  assert.match(text, /in: server\/src\/modules\/repo-intel\/INSIGHTS\.md\./);
});

test('documents, lock files and files outside a module need no insight', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/README.md', 'server/pnpm-lock.yaml', 'docs/a.md', '.github/workflows/a.yml');
  assert.equal(reminder('git commit -m x', dir), null);
});

test('the commit is found behind cd, git -C and other commands, in the folder it ran in', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/a.ts');
  const elsewhere = tmpdir();
  for (const command of [`cd ${dir} && git add . && git commit -m x`, `git -C ${dir} commit -m x`, `cd ${dir}/server && git commit -m x`]) {
    assert.ok(reminder(command, elsewhere), command);
  }
  assert.equal(reminder('git commit -m x', elsewhere), null, 'not a repository');
});

test('other commands and unreadable input get nothing', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/a.ts');
  for (const command of ['git status', 'git log', 'echo "git commit -m x"', 'grep "a; git commit" x']) {
    assert.equal(reminder(command, dir), null, command);
  }
  for (const input of ['not json', '{}', 'null', JSON.stringify({ tool_input: {} })]) assert.equal(contextFor(input), null, input);
});

test('the hook is registered, and as a command it prints JSON and exits 0', (t) => {
  const { dir, commit } = makeRepo(t);
  commit('server/src/a.ts');
  const script = fileURLToPath(new URL('./insights-reminder.mjs', import.meta.url));
  const out = execFileSync('node', [script], { input: call('git commit -m x', dir), encoding: 'utf8' });
  assert.equal(JSON.parse(out).hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.equal(execFileSync('node', [script], { input: 'x', encoding: 'utf8' }), '');
  const settings = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
  const commands = settings.hooks.PostToolUse.filter((h) => h.matcher === 'Bash').flatMap((h) => h.hooks.map((x) => x.command));
  assert.ok(commands.some((command) => command.includes('insights-reminder.mjs')));
});
