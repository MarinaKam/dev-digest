#!/usr/bin/env node
// PreToolUse hook (Bash): refuses commands that only the user runs in this
// project — file-system writes, destructive git, package installs. The agent
// gets the reason back and must hand the command to the user instead.
//
// Each shell segment (split on ; && || | newlines and $( / backticks) is
// checked by its first word, so `grep "rm -rf"` or `echo cp` are not blocked.
// The one exception is scripts/demo-reset-conventions.sh (agent may run it).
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

function gitReason(args) {
  const [sub, ...rest] = args;
  if (sub === 'worktree' && ['add', 'remove', 'prune'].includes(rest[0])) return `git worktree ${rest[0]}`;
  if (sub === 'branch' && rest.some((a) => a === '-D' || a === '--delete' || a === '-d')) return 'git branch delete';
  if (sub === 'merge' && isMergeMainIntoFeature(rest)) return null;
  if (['reset', 'merge', 'rebase', 'stash', 'clean', 'tag'].includes(sub)) return `git ${sub}`;
  if (sub === 'push' && rest.some((a) => a === '-f' || a === '--force' || a.startsWith('--force-with-lease'))) return 'git push --force';
  if (sub === 'checkout' && rest.includes('--')) return 'git checkout -- (discards changes)';
  if (sub === 'restore' && !rest.includes('--staged')) return 'git restore (discards changes)';
  return null;
}

export function blockedReason(command) {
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
      const reason = gitReason(ws.slice(1).filter((w) => !w.startsWith('-C') && w !== '--no-pager'));
      if (reason) return `\`${reason}\` is destructive git`;
    }
    if (INSTALLERS[cmd]?.includes(ws[1])) return `\`${cmd} ${ws[1]}\` installs or removes packages`;
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return; // not our payload: let the call through
  }
  const command = input?.tool_input?.command;
  if (typeof command !== 'string') return;
  const reason = blockedReason(command);
  if (!reason) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `Blocked: ${reason}. In this project the user runs this command herself ` +
          '(file-system writes, destructive git, installs). Do not retry or work around it: ' +
          'give her the exact command with a one-line description and wait for her output. ' +
          'Use the Write/Edit tools for file content.',
      },
    }),
  );
}

main();
