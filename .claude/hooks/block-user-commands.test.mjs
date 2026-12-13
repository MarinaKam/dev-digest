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
  // run-plan prints the second one to update main before it cuts the worktree.
  for (const command of ['git fetch origin', 'git fetch origin main:main']) assert.equal(bash(project, command), 'allow', command);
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
    'git fetch origin fix/x:remotes/origin/main',
    'git fetch origin "fix/x:remotes/origin/main"',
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

const LOCKS = {
  client: 'pnpm-lock.yaml',
  server: 'pnpm-lock.yaml',
  'mcp-server': 'pnpm-lock.yaml',
  evals: 'pnpm-lock.yaml',
  'reviewer-core': 'package-lock.json',
  e2e: 'package-lock.json',
};
const PNPM_INSTALL = 'pnpm install --frozen-lockfile';
const installFor = (pkg) => (LOCKS[pkg] === 'pnpm-lock.yaml' ? PNPM_INSTALL : 'npm ci');

/**
 * A main checkout `proj` with every package, the registered sibling worktree
 * `proj-run`, a worktree inside the project, a registered sibling with a foreign
 * name, and `proj-fake`: a plain folder with a matching name git knows nothing about.
 */
function makeInstallFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'wt-install-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const main = join(root, 'proj');
  const run = (cwd, ...args) => execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  const writePackages = (dir) => {
    for (const [pkg, lock] of Object.entries(LOCKS)) {
      mkdirSync(join(dir, pkg, 'src'), { recursive: true });
      writeFileSync(join(dir, pkg, lock), 'lock\n');
      writeFileSync(join(dir, pkg, 'package.json'), '{}\n');
      writeFileSync(join(dir, pkg, 'src', 'a.ts'), '');
    }
    writeFileSync(join(dir, 'server', '.npmrc'), 'node-linker=hoisted\n');
  };
  mkdirSync(main);
  run(main, 'init', '-q', '-b', 'main');
  writePackages(main);
  mkdirSync(join(main, 'docs'));
  writeFileSync(join(main, 'docs', 'pnpm-lock.yaml'), 'lock\n');
  run(main, 'add', '.');
  run(main, '-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-q', '-m', 'base');
  run(main, 'update-ref', 'refs/remotes/origin/main', 'main');
  run(main, 'worktree', 'add', '-q', '../proj-run', '-b', 'feat/run');
  run(main, 'worktree', 'add', '-q', '.claude/worktrees/proj-in', '-b', 'feat/in');
  run(main, 'worktree', 'add', '-q', '../elsewhere-run', '-b', 'feat/other');
  writePackages(join(root, 'proj-fake'));
  return { root, main, wt: join(root, 'proj-run') };
}

/** The decision for `command` in a session of `project` whose shell stands in `cwd`. */
function bashIn(project, cwd, command) {
  return decide(project, JSON.stringify({ ...JSON.parse(payload(project, 'Bash', { command })), cwd }));
}

test('the locked install is allowed in each package of a registered sibling worktree', (t) => {
  const { main, wt } = makeInstallFixture(t);
  for (const project of [wt, main]) {
    for (const pkg of Object.keys(LOCKS)) {
      const label = `${pkg}, session in ${project.split('/').pop()}`;
      assert.equal(bashIn(project, join(wt, pkg), installFor(pkg)), 'allow', `${label}, shell in the package`);
      assert.equal(bashIn(project, project, `cd ${join(wt, pkg)} && ${installFor(pkg)}`), 'allow', `${label}, cd absolute`);
    }
  }
  assert.equal(bashIn(wt, wt, `cd server && ${PNPM_INSTALL}`), 'allow', 'cd relative to the worktree root');
  mkdirSync(join(wt, 'server', 'node_modules'));
  assert.equal(bashIn(wt, wt, `cd server && ${PNPM_INSTALL}`), 'allow', 'over an existing node_modules');
});

test('the locked install is refused everywhere but a package of a registered sibling worktree', (t) => {
  const { root, main, wt } = makeInstallFixture(t);
  const places = {
    'main checkout': join(main, 'server'),
    'main checkout root': main,
    'worktree root': wt,
    'below a package': join(wt, 'server', 'src'),
    'a folder that is not a package': join(wt, 'docs'),
    'worktree inside the project': join(main, '.claude/worktrees/proj-in/server'),
    'sibling worktree with a foreign name': join(root, 'elsewhere-run/server'),
    'unregistered folder with a matching name': join(root, 'proj-fake/server'),
    'missing folder': join(root, 'proj-none/server'),
  };
  for (const project of [wt, main]) {
    for (const [name, dir] of Object.entries(places)) {
      assert.equal(bashIn(project, dir, PNPM_INSTALL), 'deny', `${name}, shell there`);
      assert.equal(bashIn(project, project, `cd ${dir} && ${PNPM_INSTALL}`), 'deny', `${name}, cd`);
    }
  }
  assert.equal(bashIn(main, main, `cd server && ${PNPM_INSTALL}`), 'deny', 'cd relative to the main checkout');
  assert.equal(bashIn(wt, wt, `cd ${wt}/../proj/server && ${PNPM_INSTALL}`), 'deny', '.. into the main checkout');
  assert.equal(bashIn(wt, wt, `cd ${wt}/client/../server && ${PNPM_INSTALL}`), 'deny', '.. is never accepted');
  const noCwd = JSON.parse(payload(wt, 'Bash', { command: PNPM_INSTALL }));
  delete noCwd.cwd;
  assert.equal(decide(wt, JSON.stringify(noCwd)), 'deny', 'no cwd');
  assert.equal(bashIn(wt, 'server', PNPM_INSTALL), 'deny', 'relative cwd');
});

test('a symlink cannot lead the locked install out of the worktree', (t) => {
  const { root, main, wt } = makeInstallFixture(t);
  symlinkSync(join(main, 'server'), join(root, 'to-main'));
  assert.equal(bashIn(wt, wt, `cd ${join(root, 'to-main')} && ${PNPM_INSTALL}`), 'deny', 'link to the main checkout');
  rmSync(join(wt, 'client'), { recursive: true });
  symlinkSync(join(main, 'client'), join(wt, 'client'));
  assert.equal(bashIn(wt, wt, `cd client && ${PNPM_INSTALL}`), 'deny', 'the package is a link to the main checkout');
  assert.equal(bashIn(wt, join(wt, 'client'), PNPM_INSTALL), 'deny', 'shell in the linked package');
  // pnpm and npm would write through this link into the dependencies of the main checkout.
  mkdirSync(join(main, 'server', 'node_modules'));
  symlinkSync(join(main, 'server', 'node_modules'), join(wt, 'server', 'node_modules'));
  assert.equal(bashIn(wt, wt, `cd server && ${PNPM_INSTALL}`), 'deny', 'node_modules is a link');
  rmSync(join(wt, 'e2e', 'package-lock.json'));
  symlinkSync(join(main, 'e2e', 'package-lock.json'), join(wt, 'e2e', 'package-lock.json'));
  assert.equal(bashIn(wt, wt, 'cd e2e && npm ci'), 'deny', 'the lock file is a link');
});

test('the locked install needs the package manager and the lock file of that package', (t) => {
  const { wt } = makeInstallFixture(t);
  assert.equal(bashIn(wt, wt, 'cd server && npm ci'), 'deny', 'npm in a pnpm package');
  assert.equal(bashIn(wt, wt, `cd e2e && ${PNPM_INSTALL}`), 'deny', 'pnpm in an npm package');
  writeFileSync(join(wt, 'server', 'package-lock.json'), '{}');
  assert.equal(bashIn(wt, wt, 'cd server && npm ci'), 'deny', 'a planted npm lock file does not change the manager');
  rmSync(join(wt, 'server', 'pnpm-lock.yaml'));
  assert.equal(bashIn(wt, wt, `cd server && ${PNPM_INSTALL}`), 'deny', 'no pnpm lock file');
  rmSync(join(wt, 'e2e', 'package-lock.json'));
  assert.equal(bashIn(wt, wt, 'cd e2e && npm ci'), 'deny', 'no npm lock file');
});

test('any other spelling of an install is refused, even in a sibling worktree', (t) => {
  const { wt } = makeInstallFixture(t);
  for (const command of [
    'pnpm install', 'pnpm i --frozen-lockfile', 'pnpm install --no-frozen-lockfile',
    'pnpm install --frozen-lockfile --force', 'pnpm --frozen-lockfile install', 'pnpm add zod', 'pnpm update',
    'pnpm remove zod', `CI=1 ${PNPM_INSTALL}`, `env ${PNPM_INSTALL}`, `sudo ${PNPM_INSTALL}`,
    `${PNPM_INSTALL} && git status`, `${PNPM_INSTALL}; pnpm add zod`, `${PNPM_INSTALL} | tail -5`,
    `${PNPM_INSTALL}\npnpm add zod`, `${PNPM_INSTALL} 2>&1`, `${PNPM_INSTALL} &`, 'pnpm install "--frozen-lockfile"',
    `${PNPM_INSTALL} $X`, `cd . && ${PNPM_INSTALL}`, `cd - && ${PNPM_INSTALL}`,
  ]) {
    assert.equal(bashIn(wt, join(wt, 'server'), command), 'deny', command);
  }
  for (const command of ['npm ci --ignore-scripts', 'npm install', 'npm install zod', 'npm update']) {
    assert.equal(bashIn(wt, join(wt, 'e2e'), command), 'deny', command);
  }
  for (const command of [
    `cd server ; ${PNPM_INSTALL}`, `cd server || ${PNPM_INSTALL}`, `cd server\n${PNPM_INSTALL}`,
    `cd "server" && ${PNPM_INSTALL}`, `cd $PWD/server && ${PNPM_INSTALL}`, `cd serve? && ${PNPM_INSTALL}`,
    `cd ~/server && ${PNPM_INSTALL}`, `cd server && cd ../client && ${PNPM_INSTALL}`,
    `cd server && ${PNPM_INSTALL} && pnpm test`, `(cd server && ${PNPM_INSTALL})`, 'cd server && pnpm install',
    'cd server && pnpm add zod',
  ]) {
    assert.equal(bashIn(wt, wt, command), 'deny', command);
  }
});

test('an installer option before the subcommand does not hide an install', (t) => {
  const project = makeProject(t);
  for (const command of [
    'pnpm --dir server install', 'pnpm --dir=server install', 'pnpm -C server add zod', 'pnpm -r update',
    'pnpm --dir server install --frozen-lockfile', 'pnpm --filter x --dir server remove zod',
    'pnpm --dir "a b" install', 'pnpm --dir a\\ b install', '(cd server && pnpm install)', '(pnpm install)',
    'npm --prefix e2e install', 'npm --prefix=e2e ci', 'npm --loglevel silent --prefix e2e uninstall x', 'npm -- ci',
    'yarn --cwd client add x', 'pip --python .venv install x', 'pip3 --verbose uninstall x', 'brew --verbose install x',
    'uv --directory x sync', 'git status && pnpm --dir server install',
  ]) {
    assert.equal(bash(project, command), 'deny', command);
  }
  for (const command of [
    'pnpm --dir server typecheck', 'pnpm -C client test', 'pnpm --dir=server lint', 'pnpm -r test',
    'npm --prefix e2e run lint', 'npm --prefix reviewer-core test', 'pnpm --version', 'pnpm', 'npm run typecheck',
    'cd server && pnpm exec vitest run --exclude "**/*.it.test.ts"', 'pnpm --dir server test -- install',
    'pnpm --dir server exec vitest run test/install.test.ts', 'uv --directory x run pytest',
  ]) {
    assert.equal(bash(project, command), 'allow', command);
  }
});

test('rebuildable output does not keep a merged worktree; any other ignored file does', (t) => {
  const { main, wt } = makeInstallFixture(t);
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'main'], { cwd: main, env: ENV });
  writeFileSync(
    join(main, '.git', 'info', 'exclude'),
    ['node_modules/', 'dist/', '.next/', 'coverage/', '*.tsbuildinfo', '.env', '.env.*', 'clones/', '/demo/', '*.log',
      '.claude/.pr-self-review.json', '.claude/handoff/', 'test-results/', 'results/', ''].join('\n'),
  );
  /** Writes the file and returns what it added: the first new folder, or the file itself. */
  const put = (file) => {
    const newFolder = mkdirSync(dirname(join(wt, file)), { recursive: true });
    writeFileSync(join(wt, file), 'x');
    return newFolder ?? join(wt, file);
  };
  const remove = 'git worktree remove ../proj-run';
  for (const file of [
    'client/node_modules/x.js', 'client/tsconfig.tsbuildinfo', 'client/.next/build.js', 'server/dist/server.js',
    'server/coverage/index.html', '.claude/.pr-self-review.json', '.claude/.pr-self-review.log',
  ]) {
    put(file);
    assert.equal(bash(main, remove), 'allow', file);
  }
  for (const file of [
    'server/.env', 'client/.env.local', 'demo/feat-x/01.mp4', 'demo/dist/01.mp4', 'server/clones/repo/a.ts',
    '.claude/handoff/feat-x.md', 'evals/results/baseline.json', 'e2e/test-results/a.png', 'server/debug.log', 'server/.claude/.pr-self-review.log',
    '.env.tsbuildinfo', 'server/src/data/dist/a.json',
  ]) {
    const added = put(file);
    assert.equal(bash(main, remove), 'deny', file);
    rmSync(added, { recursive: true });
    assert.equal(bash(main, remove), 'allow', `${file} gone`);
  }
  const commit = ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-q', '--allow-empty', '-m', 'x'];
  execFileSync('git', commit, { cwd: wt, env: ENV });
  assert.equal(bash(main, remove), 'deny', 'branch not merged');
});

/** The install fixture with made-up env files in the main checkout and in look-alike places. */
function makeEnvFixture(t) {
  const fixture = makeInstallFixture(t);
  const { root, main } = fixture;
  const exclude = ['.env', '.env.*', '!.env.example', ''].join('\n');
  writeFileSync(join(main, '.git', 'info', 'exclude'), exclude);
  for (const dir of ['', 'server', 'client', 'e2e']) writeFileSync(join(main, dir, '.env'), `FAKE_${dir}=1\n`);
  writeFileSync(join(main, 'server', '.env.local'), 'FAKE=1\n');
  writeFileSync(join(root, 'proj-fake', 'server', '.env'), 'FAKE=1\n');
  return fixture;
}

test('an agent may copy server/.env and client/.env from the main checkout into a sibling worktree', (t) => {
  const { main, wt } = makeEnvFixture(t);
  for (const pkg of ['server', 'client']) {
    const absolute = `cp -n ${join(main, pkg, '.env')} ${join(wt, pkg, '.env')}`;
    for (const project of [wt, main]) assert.equal(bashIn(project, project, absolute), 'allow', absolute);
    assert.equal(bashIn(wt, wt, `cp -n ../proj/${pkg}/.env ${pkg}/.env`), 'allow', `${pkg}, from the worktree root`);
    assert.equal(bashIn(wt, join(wt, pkg), `cp -n ../../proj/${pkg}/.env .env`), 'allow', `${pkg}, from the package`);
    assert.equal(bashIn(main, main, `cp -n ${pkg}/.env ../proj-run/${pkg}/.env`), 'allow', `${pkg}, from main`);
  }
});

test('every other copy of an env file is refused', (t) => {
  const { root, main, wt } = makeEnvFixture(t);
  const src = join(main, 'server', '.env');
  const dst = join(wt, 'server', '.env');
  for (const command of [
    `cp ${src} ${dst}`, `cp -f ${src} ${dst}`, `cp -n -f ${src} ${dst}`, `cp -nf ${src} ${dst}`, `cp -n -- ${src} ${dst}`,
    `cp -n ${src} ${join(wt, 'client', '.env')} ${dst}`, `mv -n ${src} ${dst}`, `ln ${src} ${dst}`,
    `cp -n ${join(main, '.env')} ${join(wt, '.env')}`,
    `cp -n ${join(main, 'e2e', '.env')} ${join(wt, 'e2e', '.env')}`,
    `cp -n ${join(main, 'client', '.env')} ${dst}`,
    `cp -n ${join(main, 'server', '.env.local')} ${join(wt, 'server', '.env.local')}`,
    `cp -n ${src} ${join(wt, 'server', 'env.txt')}`, `cp -n ${src} ${join(wt, 'server')}`, `cp -n ${src} ${dst}/`,
    `cp -n ${src} ${join(wt, 'server', 'src', '.env')}`, `cp -n ${src} ${join(root, 'elsewhere-run', 'server', '.env')}`,
    `cp -n ${src} ${join(main, '.claude/worktrees/proj-in/server/.env')}`,
    `cp -n ${join(root, 'proj-fake', 'server', '.env')} ${dst}`,
    `cp -n ${src} ${wt}/client/../server/.env`, `cp -n ${wt}/../proj/server/.env ${dst}`,
    `cp -n "${src}" ${dst}`, `cp -n ${main}/server/.en? ${dst}`, `cp -n ${src} ${dst} && cat ${dst}`,
    `cp -n ${src} ${dst}\ncat ${dst}`, `cp -n ${src} ${dst} > x`, `X=1 cp -n ${src} ${dst}`, `sudo cp -n ${src} ${dst}`,
    `cd server && cp -n ${src} .env`,
  ]) {
    for (const project of [wt, main]) assert.equal(bashIn(project, project, command), 'deny', command);
  }
  const noCwd = JSON.parse(payload(wt, 'Bash', { command: `cp -n ${src} ${dst}` }));
  delete noCwd.cwd;
  assert.equal(decide(wt, JSON.stringify(noCwd)), 'deny', 'no cwd');
  rmSync(src);
  assert.equal(bashIn(wt, wt, `cp -n ${src} ${dst}`), 'deny', 'missing source');
});

test('an env copy never goes back to the main checkout, over a file, or through a symlink', (t) => {
  const { root, main, wt } = makeEnvFixture(t);
  const env = (dir, pkg) => join(dir, pkg, '.env');
  const copy = (pkg) => bashIn(wt, wt, `cp -n ${env(main, pkg)} ${env(wt, pkg)}`);
  writeFileSync(env(wt, 'server'), 'OTHER=1\n');
  assert.equal(copy('server'), 'deny', 'destination exists');
  rmSync(env(main, 'server'));
  assert.equal(bashIn(wt, wt, `cp -n ${env(wt, 'server')} ${env(main, 'server')}`), 'deny', 'reversed direction');
  writeFileSync(env(main, 'server'), 'FAKE=1\n');
  rmSync(env(wt, 'server'));
  symlinkSync(join(root, 'nowhere'), env(wt, 'server'));
  assert.equal(copy('server'), 'deny', 'destination is a dangling symlink');
  rmSync(env(wt, 'server'));
  assert.equal(copy('server'), 'allow', 'destination free again');

  symlinkSync(env(main, 'server'), join(root, '.env'));
  assert.equal(bashIn(wt, wt, `cp -n ../.env ${env(wt, 'server')}`), 'deny', 'a link to the source');
  rmSync(env(main, 'server'));
  symlinkSync(env(main, 'e2e'), env(main, 'server'));
  assert.equal(copy('server'), 'deny', 'source is a symlink');

  // `cp` follows the link before it applies `..`, so this path does not mean what it spells.
  mkdirSync(join(root, 'deep', 'a'), { recursive: true });
  symlinkSync(join(root, 'deep', 'a'), join(wt, 'hop'));
  assert.equal(bashIn(wt, wt, `cp -n ${env(main, 'client')} client/.env`), 'allow', 'the plain spelling');
  assert.equal(bashIn(wt, wt, `cp -n ${env(main, 'client')} hop/../client/.env`), 'deny', '.. behind a symlink');

  rmSync(join(wt, 'client'), { recursive: true });
  symlinkSync(join(main, 'e2e'), join(wt, 'client'));
  rmSync(env(main, 'e2e'));
  assert.equal(copy('client'), 'deny', 'destination folder is a link into the main checkout');
});

test('a merged worktree may be removed with its env copies only while they match the main checkout', (t) => {
  const { main, wt } = makeEnvFixture(t);
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'main'], { cwd: main, env: ENV });
  const remove = () => runHook(main, payload(main, 'Bash', { command: 'git worktree remove ../proj-run' }));
  const copyEnv = (dir) => writeFileSync(join(wt, dir, '.env'), readFileSync(join(main, dir, '.env')));
  copyEnv('server');
  copyEnv('client');
  assert.equal(decisionOf(remove()), 'allow', 'identical copies');
  writeFileSync(join(wt, 'server', '.env'), 'FAKE_server=changed-in-the-worktree\n');
  const changed = remove();
  assert.equal(decisionOf(changed), 'deny', 'changed copy');
  assert.doesNotMatch(changed.stdout + changed.stderr, /FAKE|changed-in-the-worktree/, 'no content in the message');
  copyEnv('server');
  for (const file of ['.env', 'e2e/.env', 'server/.env.local']) {
    writeFileSync(join(wt, file), readFileSync(join(main, file)));
    assert.equal(decisionOf(remove()), 'deny', `${file}, even identical`);
    rmSync(join(wt, file));
  }
  rmSync(join(wt, 'server', '.env'));
  symlinkSync(join(main, 'server', '.env'), join(wt, 'server', '.env'));
  assert.equal(decisionOf(remove()), 'deny', 'a symlink is not a copy');
  rmSync(join(wt, 'server', '.env'));
  copyEnv('server');
  rmSync(join(main, 'server', '.env'));
  assert.equal(decisionOf(remove()), 'deny', 'the original is gone: the copy is the last one');
});

const IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid'];
const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8' });

test('the env copy needs a destination git ignores and does not track', (t) => {
  const { main, wt } = makeEnvFixture(t);
  const copy = (pkg) => bashIn(wt, wt, `cp -n ${join(main, pkg, '.env')} ${join(wt, pkg, '.env')}`);
  assert.equal(copy('server'), 'allow', 'ignored');
  writeFileSync(join(wt, '.gitignore'), '!server/.env\n');
  assert.equal(copy('server'), 'deny', 'a changed .gitignore un-ignores it');
  assert.equal(copy('client'), 'allow', 'the other one is still ignored');
  writeFileSync(join(wt, 'client', '.env'), 'FAKE=1\n');
  gitIn(wt, 'add', '-f', 'client/.env');
  rmSync(join(wt, 'client', '.env'));
  assert.equal(copy('client'), 'deny', 'tracked, although ignored and absent on disk');
});

test('git add never takes an ignored file by force, nor an env file by name', (t) => {
  const { main, wt } = makeEnvFixture(t);
  writeFileSync(join(wt, 'server', '.env'), 'FAKE=1\n');
  for (const command of [
    'git add -f x', 'git add --force x', 'git add --forc x', 'git add -Af', 'git add -fA .', 'git add -vf x', 'git add x -f',
    'git stage -f x', `git -C ${wt} add -f x`, 'git -C "a b" add -f x', 'git -c core.x=y add --force x',
    'git --no-pager add -f x', 'git --config-env a=B add -f x', 'GIT_TRACE=0 git add -f x', 'git add "-f" x', "git add '--force' x",
    'git status && git add -f x', 'git status & git add -f x', '(cd server && git add -f .env)', '(git add -f x)',
    'git -c alias.x="add -f" x .env',
    'A="add -f" git --config-env alias.x=A x .env', 'A="add -f" git --config-env=alias.x=A x .env',
    'git add server/.env', 'git add -- server/.env', 'git add ./server/.env.local', 'git add "server/.env"', 'git add a.ts .ENV',
    'git add :/.env', "git add ':(top).env'", 'git stage client/.env.production',
    'git update-index --add server/.env', 'git update-index --add --cacheinfo 100644,abc,x', 'git update-index --index-info',
    `git -C ${main} update-index --add x`,
  ]) {
    assert.equal(bashIn(wt, wt, command), 'deny', command);
  }
  for (const command of [
    'git add .', 'git add -A', 'git add -u', 'git add server/.env.example client/src/a.ts', 'git add -- server/src/a.ts',
    'git add docs/environment.md', 'cd server && git add src/a.ts', `git -C ${wt} add -A`, 'git add -p', 'git add --verbose x',
    'git update-index --refresh',
  ]) {
    assert.equal(bashIn(wt, wt, command), 'allow', command);
  }
});

test('nothing is added, committed or pushed while git holds or would take an env file', (t) => {
  const { wt } = makeEnvFixture(t);
  const commands = ['git commit -m x', 'git push -u origin feat/run'];
  const all = (expected, label, list = commands) => {
    for (const command of list) assert.equal(bashIn(wt, wt, command), expected, `${label}: ${command}`);
  };
  writeFileSync(join(wt, 'server', '.env.example'), 'KEY=\n');
  gitIn(wt, 'add', '.');
  gitIn(wt, ...IDENTITY, 'commit', '-q', '-m', 'example');
  writeFileSync(join(wt, 'server', '.env'), 'FAKE=secret-value\n');
  all('allow', 'clean, with an ignored copy on disk');

  writeFileSync(join(wt, '.gitignore'), '!server/.env\n');
  all('deny', 'un-ignored by a changed .gitignore', [...commands, 'git add -A', 'git add -A && git commit -m x']);
  gitIn(wt, 'add', 'server/.env');
  rmSync(join(wt, '.gitignore'));
  all('deny', 'staged');
  const refused = runHook(wt, payload(wt, 'Bash', { command: 'git commit -m x' }));
  assert.match(refused.stdout, /server\/\.env/, 'the refusal names the path');
  assert.doesNotMatch(refused.stdout + refused.stderr, /secret-value|FAKE/, 'and not the content');
  for (const command of [
    'git commit -am x', 'git commit --amend --no-edit', 'cd server && git commit -m x', `git -C ${wt}/server commit -m x`,
    'git commit -m "$(cat <<EOF\nfix: x\nEOF\n)"', '(cd client && git commit -m x)', 'git status & git commit -m x',
    `cd / && git -C ${wt} commit -m x`, 'git "commit" -m x',
  ]) {
    assert.equal(bashIn(wt, wt, command), 'deny', command);
  }
  gitIn(wt, ...IDENTITY, 'commit', '-q', '-m', 'leak');
  all('deny', 'tracked in HEAD');
  gitIn(wt, 'rm', '-q', '--cached', 'server/.env');
  all('deny', 'still tracked in HEAD');
  gitIn(wt, ...IDENTITY, 'commit', '-q', '-m', 'remove');
  assert.equal(bashIn(wt, wt, 'git push'), 'deny', 'an unpushed commit still holds it');
  assert.equal(bashIn(wt, wt, 'git commit -m x'), 'allow', 'the next commit does not');
});

test('a refusal about env files says how to fix it, not to hand the command over', (t) => {
  const { wt } = makeEnvFixture(t);
  const refusal = (command) =>
    JSON.parse(runHook(wt, payload(wt, 'Bash', { command })).stdout).hookSpecificOutput.permissionDecisionReason;
  for (const command of ['git add -f server/.env', 'cd $X && git commit -m x']) {
    assert.match(refusal(command), /do not hand this command to the user/, command);
    assert.doesNotMatch(refusal(command), /give her the exact command/, command);
  }
  assert.match(refusal('pnpm add zod'), /give her the exact command/);
});

test('with CDPATH set, a relative cd is not trusted', (t) => {
  const { wt } = makeInstallFixture(t);
  const decideWithCdpath = (command) =>
    decisionOf(
      spawnSync(process.execPath, [HOOK], {
        cwd: wt,
        env: { ...ENV, CLAUDE_PROJECT_DIR: wt, CDPATH: '/tmp' },
        input: payload(wt, 'Bash', { command }),
        encoding: 'utf8',
      }),
    );
  for (const rest of [PNPM_INSTALL, 'git commit -m x']) {
    assert.equal(decideWithCdpath(`cd server && ${rest}`), 'deny', rest);
    assert.equal(decideWithCdpath(`cd ${join(wt, 'server')} && ${rest}`), 'allow', rest);
  }
});

test('an add, commit or push in a repository the guard cannot name is refused', (t) => {
  const { root, main, wt } = makeEnvFixture(t);
  for (const command of [
    'git commit -m x', 'git push', `cd ${main} && git commit -m x`, `git -C ${main} commit -m x`, `cd "${main}" && git push`,
    `(cd ${main} && git commit -m x)`, 'git commit -m "docs: cd into it (first), then GIT_DIR=x"',
    'git commit -m "$(cat <<EOF\nfix: x (y)\n\nbody\nEOF\n)" && git push',
  ]) {
    assert.equal(bashIn(wt, wt, command), 'allow', command);
  }
  for (const command of [
    'cd $X && git commit -m x', 'cd $X && git add a.ts', 'cd - && git commit -m x', 'cd && git push', 'cd missing && git commit -m x', `cd ${root} && git push`,
    `git --git-dir=${main}/.git commit -m x`, `git --work-tree ${main} commit -m x`, `GIT_DIR=${main}/.git git commit -m x`,
    `export GIT_INDEX_FILE=/tmp/i; git commit -m x`, `D=$(cd ${main} && pwd) && git commit -m x`, `(cd ${main}) && git commit -m x`,
    `cd ${main} | git commit -m x`, `cd ${main} & git commit -m x`, 'popd && git commit -m x', 'git -C "$X" push',
  ]) {
    assert.equal(bashIn(wt, wt, command), 'deny', command);
  }
  const noCwd = JSON.parse(payload(wt, 'Bash', { command: 'git commit -m x' }));
  delete noCwd.cwd;
  assert.equal(decide(wt, JSON.stringify(noCwd)), 'deny', 'no cwd');
});

test('the locked install needs the package files exactly as they are on origin/main', (t) => {
  const { root, main, wt } = makeInstallFixture(t);
  const install = (pkg = 'server') => bashIn(wt, wt, `cd ${pkg} && ${installFor(pkg)}`);
  const file = (name) => join(wt, name);
  const reset = () => {
    gitIn(wt, 'update-index', '--no-skip-worktree', 'server/package.json');
    gitIn(wt, 'update-index', '--no-assume-unchanged', 'server/package.json');
    gitIn(wt, 'reset', '-q', '--hard', 'main');
    gitIn(wt, 'clean', '-qfdx');
    assert.equal(install(), 'allow', 'restored');
  };
  assert.equal(install(), 'allow', 'untouched');
  for (const name of ['server/package.json', 'server/pnpm-lock.yaml', 'server/.npmrc']) {
    writeFileSync(file(name), 'changed\n');
    assert.equal(install(), 'deny', `${name} changed`);
    assert.equal(install('client'), 'allow', `${name} does not concern client`);
    gitIn(wt, 'add', name);
    assert.equal(install(), 'deny', `${name} staged`);
    writeFileSync(file(name), readFileSync(join(main, name)));
    assert.equal(install(), 'deny', `${name} staged, the file on disk put back`);
    writeFileSync(file(name), 'changed\n');
    gitIn(wt, ...IDENTITY, 'commit', '-q', '-am', 'deps');
    assert.equal(install(), 'deny', `${name} committed`);
    reset();
  }
  for (const flag of ['--skip-worktree', '--assume-unchanged']) {
    gitIn(wt, 'update-index', flag, 'server/package.json');
    writeFileSync(file('server/package.json'), '{"changed":1}\n');
    assert.equal(gitIn(wt, 'status', '--porcelain'), '', `${flag} hides the change from git status`);
    assert.equal(install(), 'deny', flag);
    reset();
  }
  for (const name of [
    'server/pnpm-workspace.yaml', 'server/.pnpmfile.cjs', 'server/.pnpmfile.mjs', 'server/package-lock.json',
    '.npmrc', 'package.json', 'pnpm-workspace.yaml', '.pnpmfile.cjs', 'pnpm-lock.yaml', 'server/binding.gyp',
  ]) {
    writeFileSync(file(name), 'new\n');
    assert.equal(install(), 'deny', `${name} is new`);
    writeFileSync(join(main, '.git', 'info', 'exclude'), `/${name}\n`);
    assert.equal(install(), 'deny', `${name} is new and ignored`);
    writeFileSync(join(main, '.git', 'info', 'exclude'), '');
    reset();
  }
  writeFileSync(file('e2e/npm-shrinkwrap.json'), '{}');
  assert.equal(install('e2e'), 'deny', 'npm prefers a shrinkwrap file to the lock file');
  rmSync(file('server/.npmrc'));
  assert.equal(install(), 'deny', 'a config file is gone');
  reset();
  symlinkSync(join(root, 'nowhere'), file('server/.pnpmfile.cjs'));
  assert.equal(install(), 'deny', 'a new config file is a dangling link');
  reset();
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  assert.equal(install(), 'deny', 'a workspace file above the worktree');
  rmSync(join(root, 'pnpm-workspace.yaml'));

  writeFileSync(join(main, 'server', 'package.json'), '{"newer":1}\n');
  gitIn(main, ...IDENTITY, 'commit', '-q', '-am', 'deps on main');
  gitIn(main, 'update-ref', 'refs/remotes/origin/main', 'main');
  assert.equal(install(), 'allow', 'origin/main moved on: the merge base still matches');
  // A local branch with this name is what plain `origin/main` would resolve to.
  writeFileSync(file('server/package.json'), '{"changed":1}\n');
  gitIn(wt, ...IDENTITY, 'commit', '-q', '-am', 'deps');
  gitIn(wt, 'branch', 'origin/main', 'HEAD');
  assert.equal(install(), 'deny', 'a local branch named origin/main');
  gitIn(wt, 'branch', '-q', '-D', 'origin/main');
  gitIn(wt, 'reset', '-q', '--hard', 'HEAD~1');
  assert.equal(install(), 'allow', 'restored');
  gitIn(main, 'update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal(install(), 'deny', 'no origin/main to compare with');
});
