#!/usr/bin/env node
// PreToolUse hook (Bash): refuses commands that only the user runs in this
// project — file-system writes, destructive git, package installs. The agent
// gets the reason back and must hand the command to the user instead.
//
// Each shell segment (split on ; && || | newlines and $( / backticks) is
// checked by its first word, so `grep "rm -rf"` or `echo cp` are not blocked.
// The one exception is scripts/demo-reset-conventions.sh (agent may run it).
// It fails closed: a tool call it cannot read, or a crash of the hook, blocks the call.
//
// Known gap (open, same as the pr-self-review gate): it does not parse shell,
// so a command inside quotes or a wrapper passes — `bash -c "…"`, `sh -c`,
// `eval`, `"$(…)"`, backticks in quotes, quoted or escaped words ("rm", \rm,
// git "reset"), a line continuation, a variable. An agent writes `bash -c` and
// `"$(…)"` on its own, so this is a real hole, not only deliberate hiding. To
// be closed by porting the shell-aware command reader from the axiom-lab gate
// once it is verified there (one reader for both hooks).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const FS_WRITES = new Set(['cp', 'mv', 'rm', 'rmdir', 'mkdir', 'touch', 'chmod', 'chown', 'ln', 'tar', 'zip', 'unzip']);
const INSTALLERS = {
  pnpm: ['install', 'i', 'add', 'remove', 'rm', 'uninstall', 'update', 'up'],
  npm: ['install', 'i', 'ci', 'add', 'uninstall', 'remove', 'rm', 'update'],
  yarn: ['add', 'install', 'remove', 'upgrade'],
  pip: ['install', 'uninstall'],
  pip3: ['install', 'uninstall'],
  brew: ['install', 'uninstall', 'upgrade'],
  uv: ['pip', 'sync', 'lock', 'add', 'remove'],
};
const ALLOWED_SCRIPTS = ['scripts/demo-reset-conventions.sh'];

/** First real word of a segment: skips `VAR=value`, `sudo`, `env`, `command`. */
function words(segment) {
  const ws = segment.trim().split(/\s+/).filter(Boolean);
  while (ws.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[0]) || ['sudo', 'env', 'command', 'exec', 'time'].includes(ws[0]))) ws.shift();
  return ws;
}

/** The branch checked out in the project, or null when git cannot tell. */
function currentBranch() {
  try {
    const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    return execFileSync('git', ['branch', '--show-current'], { cwd, encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

/**
 * The one merge an agent may run (allowed by the user on 2026-11-29): bring main
 * into the feature branch it works on, so it can resolve the conflicts itself.
 * Only `git merge [--no-edit|--no-ff] main|origin/main`, never while on main.
 */
function isMergeMainIntoFeature(rest) {
  const refs = rest.filter((a) => !['--no-edit', '--no-ff'].includes(a));
  if (refs.length !== 1 || !['main', 'origin/main'].includes(refs[0])) return false;
  const branch = currentBranch();
  return branch !== null && branch !== 'main';
}

/**
 * Drop git's global options before the subcommand, together with their values,
 * so `git -C <dir> reset --hard` is read as `reset`, not as subcommand `<dir>`.
 */
function withoutGitGlobalOptions(args) {
  const rest = [...args];
  while (rest.length && rest[0].startsWith('-')) {
    const opt = rest.shift();
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(opt)) rest.shift();
  }
  return rest;
}

function gitReason(args) {
  const [sub, ...rest] = args;
  if (sub === 'worktree' && ['add', 'remove', 'prune'].includes(rest[0])) return `git worktree ${rest[0]}`;
  if (sub === 'branch' && rest.some((a) => a === '-D' || a === '--delete' || a === '-d')) return 'git branch delete';
  if (['reset', 'merge', 'rebase', 'stash', 'clean', 'tag'].includes(sub)) return `git ${sub}`;
  if (sub === 'push' && rest.some((a) => a === '-f' || a === '--force' || a.startsWith('--force-with-lease'))) return 'git push --force';
  if (sub === 'checkout' && rest.includes('--')) return 'git checkout -- (discards changes)';
  if (sub === 'restore' && !rest.includes('--staged')) return 'git restore (discards changes)';
  return null;
}

/**
 * The merge exception holds only for a command that is that one merge and
 * nothing else: no earlier `git checkout main` / `cd elsewhere` can change the
 * branch or the repo between this check and the merge, and no `-C`,
 * `--git-dir`, `--work-tree` or GIT_DIR / GIT_WORK_TREE points it at another repo.
 */
function isSoleMergeOfMain(command) {
  const segments = command.split(/&&|\|\||;|\||\n|\$\(|`|&/).filter((s) => s.trim());
  if (segments.length !== 1) return false;
  const ws = segments[0].trim().split(/\s+/);
  if (ws[0] !== 'git' || ws[1] !== 'merge') return false;
  if (/\bGIT_(DIR|WORK_TREE)=|--git-dir|--work-tree|\s-C\s|\s-c\s/.test(command)) return false;
  return isMergeMainIntoFeature(ws.slice(2));
}

export function blockedReason(command) {
  if (isSoleMergeOfMain(command)) return null;
  const segments = command.split(/&&|\|\||;|\||\n|\$\(|`/);
  for (const segment of segments) {
    const ws = words(segment);
    if (!ws.length) continue;
    const cmd = ws[0].replace(/^.*\//, '');
    if (ALLOWED_SCRIPTS.some((s) => ws[0].endsWith(s))) continue;
    if (FS_WRITES.has(cmd)) return `\`${cmd}\` writes to the file system`;
    if (cmd === 'xargs' && ws.slice(1).some((w) => FS_WRITES.has(w))) return '`xargs` with a file-system write';
    if (cmd === 'find' && ws.some((w) => w === '-delete' || w === '-exec' || w === '-execdir')) return '`find` that deletes or executes';
    if (cmd === 'git') {
      const reason = gitReason(withoutGitGlobalOptions(ws.slice(1)));
      if (reason) return `\`${reason}\` is destructive git`;
    }
    if (INSTALLERS[cmd]?.includes(ws[1])) return `\`${cmd} ${ws[1]}\` installs or removes packages`;
  }
  return null;
}

// Tools whose `command` is a shell line. Claude Code also runs a `Bash` matcher for Monitor.
// Same reading as readToolCall in the pr-self-review skill's lib.mjs; keep the two in step.
const SHELL_TOOLS = new Set(['bash', 'monitor']);

/** Monitor's WebSocket form ({ ws: { url } }) runs no shell, so it has no command to check. */
function isMonitorWatch(name, input) {
  return name === 'Monitor' && isPlainObject(input.ws) && typeof input.ws.url === 'string';
}
const PLAIN_TOOL_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the PreToolUse payload and fails closed: `{ command }` to classify, `{ allow: true }`
 * for a tool that is clearly not a shell and has no command, `{ unreadable: reason }` else.
 * A string `command` is classified whatever the tool name says (`bash`, ` Bash`, `Edit`).
 */
function readToolCall(stdin) {
  let call;
  try {
    call = JSON.parse(stdin);
  } catch {
    return { unreadable: 'the tool call is not valid JSON' };
  }
  if (!isPlainObject(call)) return { unreadable: 'the tool call is not a JSON object' };
  const name = call.tool_name;
  if (typeof name !== 'string' || name === '') return { unreadable: 'the tool call has no tool name' };
  if (!isPlainObject(call.tool_input)) return { unreadable: 'the tool call has no tool input' };
  const { command } = call.tool_input;
  if (typeof command === 'string') return { command };
  if (command !== undefined) return { unreadable: 'the command is not a string' };
  if (isMonitorWatch(name, call.tool_input)) return { allow: true };
  const shellLike = !PLAIN_TOOL_NAME.test(name) || SHELL_TOOLS.has(name.toLowerCase());
  return shellLike ? { unreadable: 'the shell call has no command' } : { allow: true };
}

function writeDeny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }),
  );
}

function userOnlyReason(reason) {
  return (
    `Blocked: ${reason}. In this project the user runs this command herself ` +
    '(file-system writes, destructive git, installs). Do not retry or work around it: ' +
    'give her the exact command with a one-line description and wait for her output. ' +
    'Use the Write/Edit tools for file content.'
  );
}

function main() {
  const call = readToolCall(readFileSync(0, 'utf8'));
  if (call.allow) return;
  if (call.unreadable) {
    writeDeny(`Blocked: the user-only command guard cannot read this tool call (${call.unreadable}).`);
    return;
  }
  const reason = blockedReason(call.command);
  if (reason) writeDeny(userOnlyReason(reason));
}

// Any exception blocks the call: exit 2 is a block for Claude Code, every other non-zero
// exit would let the call run.
try {
  main();
} catch (error) {
  process.stderr.write(`user-only command guard failed (${error?.message}); the command is blocked.\n`);
  process.exitCode = 2;
}
