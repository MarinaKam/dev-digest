// Run: node --test ".claude/hooks/*.test.mjs"
// The user-only command guard must fail closed: a tool call it cannot read, or a crash of
// the hook itself, blocks the call. Every test works in a throwaway folder under the temp dir.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'block-user-commands.mjs');
const SETTINGS = join(dirname(fileURLToPath(import.meta.url)), '..', 'settings.json');
const HOOK_PATH_IN_PROJECT = '.claude/hooks/block-user-commands.mjs';
const { CLAUDE_PROJECT_DIR: _project, ...inherited } = process.env;
const ENV = { ...inherited, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

/** A git repository on a feature branch, so the merge exception has a branch to read. */
function makeProject(t, branch = 'feat/x') {
  const dir = mkdtempSync(join(tmpdir(), 'block-user-commands-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', '-b', branch], { cwd: dir, env: ENV });
  return dir;
}

/** A payload shaped like the one Claude Code sends to a PreToolUse hook. */
function payload(project, toolName, toolInput) {
  return JSON.stringify({
    session_id: 'abc123',
    transcript_path: '/tmp/transcript.jsonl',
    cwd: project,
    permission_mode: 'default',
    hook_event_name: 'PreToolUse',
    tool_name: toolName,
    tool_input: toolInput,
    tool_use_id: 'toolu_01',
  });
}

/** allow | deny | fail-open (any exit Claude Code treats as a non-blocking error). */
function decisionOf(result) {
  if (result.status === 2) return 'deny';
  if (result.status !== 0) return `fail-open (exit ${result.status})`;
  if (!result.stdout.trim()) return 'allow';
  const output = JSON.parse(result.stdout);
  return output.hookSpecificOutput?.permissionDecision === 'deny' ? 'deny' : 'allow';
}

function runHook(project, input) {
  return spawnSync(process.execPath, [HOOK], {
    cwd: project,
    env: { ...ENV, CLAUDE_PROJECT_DIR: project },
    input,
    encoding: 'utf8',
  });
}

function decide(project, input) {
  return decisionOf(runHook(project, input));
}

test('a tool call that is not a readable JSON object is denied', (t) => {
  const project = makeProject(t);
  const unreadable = {
    truncated: '{"tool_name":"Bash","tool_input":{"command":"ls"',
    'not json': 'not json',
    empty: '',
    whitespace: '  \n',
    array: '[{"tool_name":"Bash","tool_input":{"command":"ls"}}]',
    number: '42',
    null: 'null',
    string: '"Bash"',
  };
  for (const [name, input] of Object.entries(unreadable)) {
    assert.equal(decide(project, input), 'deny', name);
  }
});

test('a shell call without a string command is denied', (t) => {
  const project = makeProject(t);
  const cases = {
    'tool_input missing': JSON.stringify({ tool_name: 'Bash' }),
    'tool_input null': payload(project, 'Bash', null),
    'tool_input a string': payload(project, 'Bash', 'rm -rf x'),
    'command missing': payload(project, 'Bash', {}),
    'command a number': payload(project, 'Bash', { command: 42 }),
    'command an array': payload(project, 'Bash', { command: ['rm', '-rf', 'x'] }),
    'command null': payload(project, 'Bash', { command: null }),
    'Monitor without command': payload(project, 'Monitor', { description: 'x' }),
  };
  for (const [name, input] of Object.entries(cases)) {
    assert.equal(decide(project, input), 'deny', name);
  }
});

test("Monitor's WebSocket watch has no command and is let through; its look-alikes are not", (t) => {
  const project = makeProject(t);
  assert.equal(decide(project, payload(project, 'Monitor', { ws: { url: 'wss://x.invalid' }, description: 'x' })), 'allow');
  assert.equal(decide(project, payload(project, 'monitor', { ws: { url: 'wss://x.invalid' } })), 'deny');
  assert.equal(decide(project, payload(project, 'Monitor', { ws: { url: 1 } })), 'deny');
  assert.equal(decide(project, payload(project, 'Monitor', { ws: 'wss://x.invalid' })), 'deny');
});

test('a missing, non-string or odd tool name is never read as a harmless tool', (t) => {
  const project = makeProject(t);
  const rm = { command: 'rm -rf build' };
  assert.equal(decide(project, JSON.stringify({ tool_input: rm })), 'deny', 'tool_name missing');
  assert.equal(decide(project, payload(project, 42, rm)), 'deny', 'tool_name a number');
  assert.equal(decide(project, payload(project, null, rm)), 'deny', 'tool_name null');
  assert.equal(decide(project, payload(project, '', rm)), 'deny', 'tool_name empty');
  for (const name of ['bash', ' Bash', 'Bash ', 'BASH', 'Bash\n', 'Bash​', 'Edit', 'Monitor']) {
    assert.equal(decide(project, payload(project, name, rm)), 'deny', JSON.stringify(name));
  }
  for (const name of ['bash', ' Bash', 'Bash​']) {
    assert.equal(decide(project, payload(project, name, {})), 'deny', `${JSON.stringify(name)} without command`);
    assert.equal(decide(project, payload(project, name, { command: 'ls' })), 'allow', `${JSON.stringify(name)} ls`);
  }
});

test('a tool that is clearly not a shell and carries no command is allowed', (t) => {
  const project = makeProject(t);
  assert.equal(decide(project, payload(project, 'Edit', { file_path: '/x', old_string: 'a', new_string: 'b' })), 'allow');
  assert.equal(decide(project, payload(project, 'mcp__serena__read_file', { path: 'x' })), 'allow');
});

test('existing decisions on valid Bash calls are unchanged', (t) => {
  const project = makeProject(t);
  const bash = (command) => decide(project, payload(project, 'Bash', { command }));
  assert.equal(bash('rm -rf build'), 'deny');
  assert.equal(bash('git reset --hard HEAD~1'), 'deny');
  assert.equal(bash('pnpm install'), 'deny');
  assert.equal(bash('git status'), 'allow');
  assert.equal(bash('grep "rm -rf" notes.txt'), 'allow');
  assert.equal(bash('git merge main'), 'allow');
  assert.equal(bash('git merge --no-edit origin/main'), 'allow');
  assert.equal(bash('gh pr merge 1 ; git reset --hard'), 'deny');
  assert.equal(bash('git merge main && git reset --hard'), 'deny');
  assert.equal(bash('echo "x; rm -rf y'), 'deny', 'unclosed quote');
  assert.equal(bash("echo 'x; git reset --hard"), 'deny', 'unclosed single quote');
});

test('the merge exception does not hold on main', (t) => {
  const project = makeProject(t, 'main');
  assert.equal(decide(project, payload(project, 'Bash', { command: 'git merge main' })), 'deny');
});

/** The hook command exactly as .claude/settings.json registers it. */
function settingsCommand() {
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  const entry = settings.hooks.PreToolUse.find((group) => group.matcher === 'Bash');
  return entry.hooks.find((hook) => hook.command.includes('block-user-commands.mjs'));
}

/** A project folder holding the hook script (or a broken stand-in for it). */
function projectWithHook(t, source) {
  const project = makeProject(t);
  if (source !== null) {
    mkdirSync(join(project, '.claude/hooks'), { recursive: true });
    writeFileSync(join(project, HOOK_PATH_IN_PROJECT), source);
  }
  return project;
}

function runSettingsCommand(project, input, shell) {
  return spawnSync(shell, ['-c', settingsCommand().command], {
    cwd: project,
    env: { ...ENV, CLAUDE_PROJECT_DIR: project },
    input,
    encoding: 'utf8',
  });
}

test('end to end: the registered command decides a real-shaped payload', (t) => {
  const project = projectWithHook(t, readFileSync(HOOK, 'utf8'));
  for (const shell of ['sh', 'bash']) {
    const rm = runSettingsCommand(project, payload(project, 'Bash', { command: 'rm -rf build' }), shell);
    assert.equal(decisionOf(rm), 'deny', shell);
    assert.match(rm.stdout, /writes to the file system/);
    assert.equal(decisionOf(runSettingsCommand(project, payload(project, 'Bash', { command: 'ls' }), shell)), 'allow');
    assert.equal(decisionOf(runSettingsCommand(project, '{"tool_name":"Bash"', shell)), 'deny', `${shell} truncated`);
  }
});

test('end to end: a missing, broken or failing hook script blocks the call', (t) => {
  const broken = {
    missing: null,
    'syntax error': 'export function (\n',
    'exits 1': 'process.exit(1);\n',
    throws: 'throw new Error("boom");\n',
  };
  for (const [name, source] of Object.entries(broken)) {
    const project = projectWithHook(t, source);
    const result = runSettingsCommand(project, payload(project, 'Bash', { command: 'ls' }), 'sh');
    assert.equal(result.status, 2, `${name}: exit ${result.status}`);
    assert.match(result.stderr, /blocked/, name);
  }
});

test('the registered hook asks Claude Code to block on any failure of its own', () => {
  assert.equal(settingsCommand().onFailure, 'block');
});

function bash(project, command) {
  return decide(project, payload(project, 'Bash', { command }));
}

test('an agent may add a sibling worktree on a new branch from main, and nothing looser', (t) => {
  const project = makeProject(t);
  const sib = `../${project.split('/').pop()}`;
  assert.equal(bash(project, `git worktree add ${sib}-followups -b fix/pr17-followups main`), 'allow');
  // From a subfolder `../` points inside the project; without a cwd nothing is proven.
  mkdirSync(join(project, 'server'));
  const fromServer = payload(join(project, 'server'), 'Bash', { command: `git worktree add ${sib}-x -b fix/x main` });
  assert.equal(decide(project, fromServer), 'deny', 'shell in a subfolder');
  const noCwd = JSON.parse(payload(project, 'Bash', { command: `git worktree add ${sib}-x -b fix/x main` }));
  delete noCwd.cwd;
  assert.equal(decide(project, JSON.stringify(noCwd)), 'deny', 'no cwd');
  for (const command of [
    `git worktree add ${sib}-x -b fix/x origin/main`,
    'git update-ref refs/remotes/origin/main HEAD',
    'git symbolic-ref refs/remotes/origin/main refs/heads/fix/x',
    'git fetch origin fix/x:refs/remotes/origin/main',
    'git fetch origin +fix/x:main',
    'git push . fix/x:refs/remotes/origin/main',
    'git branch -f main fix/x',
    'git worktree add .claude/worktrees/x -b fix/x main',
    'git worktree add ../other-repo-x -b fix/x main',
    `git worktree add ${sib}-x main`,
    `git worktree add ${sib}-x -b fix/x feature/y`,
    `git worktree add ${sib}-x -b wip main`,
    `git worktree add ${sib}-x -b fix/x main && git push -f`,
    `git worktree add "${sib}-x" -b fix/x main`,
    `git worktree add ${sib}-x -b fix/x main $(rm -rf y)`,
    `GIT_DIR=/tmp/x git worktree add ${sib}-x -b fix/x main`,
    `git -C /tmp worktree add ${sib}-x -b fix/x main`,
    `git worktree add ${sib}-../../etc -b fix/x main`,
  ]) {
    assert.equal(bash(project, command), 'deny', command);
  }
});

test('an agent may remove a sibling worktree only once its branch is merged into origin/main', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wt-remove-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, ...args) => execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  const commit = (cwd, msg) =>
    run(cwd, '-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-q', '--allow-empty', '-m', msg);
  const origin = join(root, 'origin.git');
  run(root, 'init', '-q', '--bare', '-b', 'main', origin);
  const project = join(root, 'proj');
  run(root, 'clone', '-q', origin, project);
  commit(project, 'base');
  run(project, 'push', '-q', 'origin', 'HEAD:main');
  run(project, 'worktree', 'add', '-q', '../proj-done', '-b', 'fix/done', 'main');
  commit(join(root, 'proj-done'), 'done');
  run(project, 'worktree', 'add', '-q', '../proj-open', '-b', 'fix/open', 'main');
  commit(join(root, 'proj-open'), 'open');
  run(project, 'merge', '-q', '--ff-only', 'fix/done');
  run(project, 'push', '-q', 'origin', 'HEAD:main');
  run(project, 'fetch', '-q', 'origin');
  mkdirSync(join(root, 'proj-done', 'node_modules'));
  writeFileSync(join(root, 'proj-done', 'node_modules', 'x.js'), '');
  writeFileSync(join(project, '.git', 'info', 'exclude'), 'node_modules/\n.env\n');
  assert.equal(bash(project, 'git worktree remove ../proj-done'), 'allow', 'only node_modules is ignored');
  writeFileSync(join(root, 'proj-done', '.env'), 'SECRET=x\n');
  assert.equal(bash(project, 'git worktree remove ../proj-done'), 'deny', 'an ignored .env would be lost');
  run(join(root, 'proj-done'), 'config', 'status.showUntrackedFiles', 'no');
  assert.equal(bash(project, 'git worktree remove ../proj-done'), 'deny', 'local config cannot hide the .env');
  rmSync(join(root, 'proj-done', '.env'));
  assert.equal(bash(project, 'git worktree remove ../proj-open'), 'deny', 'branch not merged');
  assert.equal(bash(project, 'git worktree remove ../proj-missing'), 'deny', 'not a worktree');
  assert.equal(bash(project, 'git worktree remove --force ../proj-done'), 'deny', 'force');
  assert.equal(bash(project, 'git worktree remove ../proj-done && git branch -D fix/done'), 'deny', 'chained');
  run(project, 'worktree', 'remove', '../proj-done');
  assert.equal(bash(project, 'git branch -d fix/done'), 'allow', 'merged branch');
  assert.equal(bash(project, 'git branch -d fix/open'), 'deny', 'unmerged branch');
  assert.equal(bash(project, 'git branch -d fix/done fix/open'), 'deny', 'one of them unmerged');
  assert.equal(bash(project, 'git branch -D fix/done'), 'deny', 'force delete stays the user');
  assert.equal(bash(project, 'git branch -d main'), 'deny', 'main');
  assert.equal(bash(project, 'git branch -d fix/done && git push -f'), 'deny', 'chained');
});

test('an agent may delete only files git neither tracks nor ignores', (t) => {
  const project = makeProject(t);
  const run = (...args) => execFileSync('git', args, { cwd: project, env: ENV, encoding: 'utf8' });
  writeFileSync(join(project, 'tracked.md'), 'x');
  mkdirSync(join(project, 'mixed'));
  writeFileSync(join(project, 'mixed', 'tracked.ts'), 'x');
  run('add', 'tracked.md', 'mixed/tracked.ts');
  run('-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-q', '-m', 'base');
  writeFileSync(join(project, '.git', 'info', 'exclude'), 'ignored.log\nnode_modules/\n');
  writeFileSync(join(project, 'stray.png'), 'x');
  writeFileSync(join(project, 'stray2.md'), 'x');
  mkdirSync(join(project, 'junk'));
  writeFileSync(join(project, 'junk', 'a.md'), 'x');
  writeFileSync(join(project, 'mixed', 'new.ts'), 'x');
  writeFileSync(join(project, 'ignored.log'), 'x');
  mkdirSync(join(project, 'withdeps'));
  writeFileSync(join(project, 'withdeps', 'a.md'), 'x');
  mkdirSync(join(project, 'withdeps', 'node_modules'));
  writeFileSync(join(project, 'withdeps', 'node_modules', 'x.js'), 'x');
  writeFileSync(join(project, '.env.local'), 'SECRET=x');
  mkdirSync(join(project, 'empty'));
  const outside = mkdtempSync(join(tmpdir(), 'rm-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, 'victim.md'), 'x');
  symlinkSync(join(outside, 'victim.md'), join(project, 'link.md'));
  symlinkSync(outside, join(project, 'linkdir'));

  assert.equal(bash(project, 'rm stray.png'), 'allow', 'untracked file');
  assert.equal(bash(project, 'rm stray.png stray2.md'), 'allow', 'several untracked files');
  assert.equal(bash(project, 'rm -r junk'), 'allow', 'untracked folder');
  assert.equal(bash(project, 'rm -rf junk/'), 'allow', 'untracked folder, trailing slash');
  assert.equal(bash(project, 'rm mixed/new.ts'), 'allow', 'untracked file next to tracked ones');
  assert.equal(bash(project, 'rm tracked.md'), 'deny', 'tracked file');
  assert.equal(bash(project, 'rm stray.png tracked.md'), 'deny', 'one of them tracked');
  assert.equal(bash(project, 'rm -r mixed'), 'deny', 'folder holding a tracked file');
  assert.equal(bash(project, 'rm ignored.log'), 'deny', 'ignored file');
  assert.equal(bash(project, 'rm -r withdeps'), 'deny', 'folder holding ignored files');
  assert.equal(bash(project, 'rm .env.local'), 'deny', 'env file, even when not ignored');
  assert.equal(bash(project, 'rm -r empty'), 'deny', 'empty folder: git cannot vouch for it');
  mkdirSync(join(project, 'withenv'));
  writeFileSync(join(project, 'withenv', 'a.md'), 'x');
  writeFileSync(join(project, 'withenv', '.env.local'), 'SECRET=x');
  assert.equal(bash(project, 'rm -r withenv'), 'deny', 'folder holding an env file, even when not ignored');
  assert.equal(bash(project, 'rm missing.md'), 'deny', 'missing file');
  assert.equal(bash(project, 'rm link.md'), 'deny', 'symlink');
  assert.equal(bash(project, 'rm linkdir/victim.md'), 'deny', 'through a symlinked folder');
  assert.equal(bash(project, `rm ${join(project, 'stray.png')}`), 'deny', 'absolute path');
  assert.equal(bash(project, 'rm ../x/stray.png'), 'deny', 'parent segment');
  assert.equal(bash(project, 'rm ./stray.png'), 'deny', 'dot segment');
  assert.equal(bash(project, 'rm *.png'), 'deny', 'glob');
  assert.equal(bash(project, 'rm "stray.png"'), 'deny', 'quoted');
  assert.equal(bash(project, 'rm stray.png && git reset --hard'), 'deny', 'chained');
  assert.equal(bash(project, 'rm -i stray.png'), 'deny', 'unknown option');
  assert.equal(bash(project, 'rm'), 'deny', 'no path');
  assert.equal(bash(project, 'rm .git/config'), 'deny', '.git');
  // A nested repository or worktree shows up as one `?? folder/` entry; git does
  // not look inside, so its tracked files and its .env would go with it.
  mkdirSync(join(project, 'nest', 'inner'), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: join(project, 'nest', 'inner'), env: ENV });
  writeFileSync(join(project, 'nest', 'inner', '.env'), 'SECRET=x');
  writeFileSync(join(project, 'nest', 'inner', 'code.ts'), 'x');
  execFileSync('git', ['add', 'code.ts'], { cwd: join(project, 'nest', 'inner'), env: ENV });
  assert.equal(bash(project, 'rm -r nest'), 'deny', 'folder holding a nested repository');
  assert.equal(bash(project, 'rm -r nest/inner'), 'deny', 'a nested repository itself');
  const inSubfolder = { ...JSON.parse(payload(project, 'Bash', { command: 'rm a.md' })), cwd: join(project, 'junk') };
  assert.equal(decide(project, JSON.stringify(inSubfolder)), 'deny', 'shell not in the project root');
});
