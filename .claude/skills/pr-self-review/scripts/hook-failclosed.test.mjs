// Run: node --test ".claude/skills/pr-self-review/scripts/*.test.mjs"
// The gate hook must fail closed: a tool call it cannot read, a guarded command it cannot
// place in a repository, or a crash of gate.mjs blocks the call (exit 2). Every test works
// in its own throwaway folder under the system temp folder.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = dirname(fileURLToPath(import.meta.url));
const GATE = join(SCRIPTS, 'gate.mjs');
const SETTINGS = join(SCRIPTS, '..', '..', '..', 'settings.json');
const SCRIPTS_IN_PROJECT = '.claude/skills/pr-self-review/scripts';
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

function tempDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function git(repo, ...args) {
  return execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' });
}

/** A feature branch with one committed backend change and no recorded verdict. */
function makeRepo(t) {
  const repo = tempDir(t, 'pr-self-review-failclosed-');
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  writeFileSync(join(repo, 'a.ts'), 'export const a = 2;\n');
  git(repo, 'commit', '-q', '-am', 'change');
  return repo;
}

function payload(cwd, toolName, toolInput) {
  return JSON.stringify({
    session_id: 'abc123',
    transcript_path: '/tmp/transcript.jsonl',
    cwd,
    permission_mode: 'default',
    hook_event_name: 'PreToolUse',
    tool_name: toolName,
    tool_input: toolInput,
    tool_use_id: 'toolu_01',
  });
}

function gateHook(cwd, input, stdio) {
  return spawnSync(process.execPath, [GATE, 'hook'], {
    cwd,
    env: { ...ENV, CLAUDE_PROJECT_DIR: cwd },
    input,
    stdio,
    encoding: 'utf8',
  });
}

test('a tool call that is not a readable JSON object is denied', (t) => {
  const repo = makeRepo(t);
  const unreadable = {
    truncated: '{"tool_name":"Bash","tool_input":{"command":"git push"',
    'not json': 'not json',
    empty: '',
    array: '[{"tool_name":"Bash","tool_input":{"command":"ls"}}]',
    number: '42',
    null: 'null',
  };
  for (const [name, input] of Object.entries(unreadable)) {
    const result = gateHook(repo, input);
    assert.equal(result.status, 2, `${name}: exit ${result.status}`);
    assert.match(result.stderr, /cannot read this tool call/, name);
  }
});

test('a shell call without a string command is denied', (t) => {
  const repo = makeRepo(t);
  const cases = {
    'tool_input missing': JSON.stringify({ tool_name: 'Bash', cwd: repo }),
    'tool_input null': payload(repo, 'Bash', null),
    'command missing': payload(repo, 'Bash', {}),
    'command a number': payload(repo, 'Bash', { command: 42 }),
    'command an array': payload(repo, 'Bash', { command: ['git', 'push'] }),
    'Monitor without command': payload(repo, 'Monitor', { description: 'x' }),
  };
  for (const [name, input] of Object.entries(cases)) {
    assert.equal(gateHook(repo, input).status, 2, name);
  }
});

test("Monitor's WebSocket watch has no command and is let through; its look-alikes are not", (t) => {
  const repo = makeRepo(t);
  assert.equal(gateHook(repo, payload(repo, 'Monitor', { ws: { url: 'wss://x.invalid' }, description: 'x' })).status, 0);
  assert.equal(gateHook(repo, payload(repo, 'monitor', { ws: { url: 'wss://x.invalid' } })).status, 2);
  assert.equal(gateHook(repo, payload(repo, 'Monitor', { ws: { url: 1 } })).status, 2);
  assert.equal(gateHook(repo, payload(repo, 'Monitor', { ws: 'wss://x.invalid' })).status, 2);
});

test('a missing, non-string or odd tool name is never read as a harmless tool', (t) => {
  const repo = makeRepo(t);
  const push = { command: 'git push' };
  assert.equal(gateHook(repo, JSON.stringify({ tool_input: push, cwd: repo })).status, 2, 'tool_name missing');
  assert.equal(gateHook(repo, payload(repo, 42, push)).status, 2, 'tool_name a number');
  for (const name of ['bash', ' Bash', 'BASH', 'Bash​', 'Edit', 'Monitor']) {
    assert.equal(gateHook(repo, payload(repo, name, push)).status, 2, JSON.stringify(name));
  }
  for (const name of ['bash', ' Bash', 'Bash​']) {
    assert.equal(gateHook(repo, payload(repo, name, {})).status, 2, `${JSON.stringify(name)} without command`);
    assert.equal(gateHook(repo, payload(repo, name, { command: 'git status' })).status, 0, `${name} status`);
  }
});

test('a tool that is clearly not a shell and carries no command is allowed', (t) => {
  const repo = makeRepo(t);
  assert.equal(gateHook(repo, payload(repo, 'Edit', { file_path: '/x', old_string: 'a', new_string: 'b' })).status, 0);
});

test('a guarded command outside any git repository is denied', (t) => {
  const outside = tempDir(t, 'pr-self-review-norepo-');
  const env = { ...ENV, GIT_CEILING_DIRECTORIES: dirname(outside) };
  const result = spawnSync(process.execPath, [GATE, 'hook'], {
    cwd: outside,
    env,
    input: payload(outside, 'Bash', { command: 'git push' }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 2, result.stderr);
  const harmless = spawnSync(process.execPath, [GATE, 'hook'], {
    cwd: outside,
    env,
    input: payload(outside, 'Bash', { command: 'ls' }),
    encoding: 'utf8',
  });
  assert.equal(harmless.status, 0, 'an unguarded command does not need a repository');
});

test('a cwd of the wrong type does not open the gate', (t) => {
  const repo = makeRepo(t);
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: { path: repo } });
  assert.equal(gateHook(repo, input).status, 2);
});

test('an exception in hook mode is a deny, not a non-blocking exit 1', (t) => {
  const repo = makeRepo(t);
  const fd = openSync(repo, 'r'); // a folder as stdin: reading it throws EISDIR
  t.after(() => closeSync(fd));
  const result = gateHook(repo, undefined, [fd, 'pipe', 'pipe']);
  assert.equal(result.status, 2, result.stderr);
});

test('an unclosed quote does not hide a guarded command', (t) => {
  const repo = makeRepo(t);
  for (const command of ['echo "x; git push', "echo 'x; git push", 'echo "x\ngit push', 'git push "unclosed']) {
    assert.equal(gateHook(repo, payload(repo, 'Bash', { command })).status, 2, JSON.stringify(command));
  }
});

/** The gate hook command exactly as .claude/settings.json registers it. */
function settingsHook() {
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  const entry = settings.hooks.PreToolUse.find((group) => group.matcher === 'Bash');
  return entry.hooks.find((hook) => hook.command.includes('check-gate.sh'));
}

/** A project whose skill folder holds the real wrapper and the given gate files. */
function projectWithGate(t, files) {
  const project = makeRepo(t);
  const scripts = join(project, SCRIPTS_IN_PROJECT);
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, 'check-gate.sh'), readFileSync(join(SCRIPTS, 'check-gate.sh'), 'utf8'));
  for (const [name, source] of Object.entries(files)) writeFileSync(join(scripts, name), source);
  git(project, 'add', '-A');
  git(project, 'commit', '-q', '-m', 'add gate');
  return project;
}

function runSettingsCommand(project, input, shell = 'sh') {
  return spawnSync(shell, ['-c', settingsHook().command], {
    cwd: project,
    env: { ...ENV, CLAUDE_PROJECT_DIR: project },
    input,
    encoding: 'utf8',
  });
}

const REAL_GATE = () => ({
  'gate.mjs': readFileSync(GATE, 'utf8'),
  'lib.mjs': readFileSync(join(SCRIPTS, 'lib.mjs'), 'utf8'),
});

test('end to end: the registered command decides a real-shaped payload', (t) => {
  const project = projectWithGate(t, REAL_GATE());
  for (const shell of ['sh', 'bash']) {
    const push = runSettingsCommand(project, payload(project, 'Bash', { command: 'git push -u origin feat/x' }), shell);
    assert.equal(push.status, 2, `${shell}: ${push.stderr}`);
    assert.match(push.stderr, /No self-review is recorded/);
    assert.equal(runSettingsCommand(project, payload(project, 'Bash', { command: 'git status' }), shell).status, 0);
    assert.equal(runSettingsCommand(project, '', shell).status, 2, `${shell} empty stdin`);
  }
});

test('end to end: a missing, broken or failing gate blocks the call', (t) => {
  const broken = {
    'gate.mjs missing': { 'lib.mjs': REAL_GATE()['lib.mjs'] },
    'gate.mjs syntax error': { ...REAL_GATE(), 'gate.mjs': 'export function (\n' },
    'lib.mjs syntax error': { ...REAL_GATE(), 'lib.mjs': 'export const = ;\n' },
    'gate.mjs exits 1': { ...REAL_GATE(), 'gate.mjs': 'process.exit(1);\n' },
    'gate.mjs exits 3': { ...REAL_GATE(), 'gate.mjs': 'process.exit(3);\n' },
    'gate.mjs killed': { ...REAL_GATE(), 'gate.mjs': 'process.kill(process.pid, "SIGKILL");\n' },
  };
  for (const [name, files] of Object.entries(broken)) {
    const project = projectWithGate(t, files);
    const result = runSettingsCommand(project, payload(project, 'Bash', { command: 'git status' }));
    assert.equal(result.status, 2, `${name}: exit ${result.status}`);
    assert.match(result.stderr, /pr-self-review gate failed/, name);
  }
});

test('the wrapper passes the gate decisions 0 and 2 through unchanged', (t) => {
  for (const code of [0, 2]) {
    const project = projectWithGate(t, { ...REAL_GATE(), 'gate.mjs': `process.exit(${code});\n` });
    assert.equal(runSettingsCommand(project, payload(project, 'Bash', { command: 'ls' })).status, code);
  }
});

test('the registered hook asks Claude Code to block on any failure of its own', () => {
  assert.equal(settingsHook().onFailure, 'block');
});
