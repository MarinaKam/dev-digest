#!/usr/bin/env node
// PreToolUse hook (Bash): refuses commands that only the user runs in this
// project — file-system writes, destructive git, package installs. The agent
// gets the reason back and must hand the command to the user instead.
//
// Each shell segment (split on ; && || | newlines and $( / backticks) is
// checked by its first word, so `grep "rm -rf"` or `echo cp` are not blocked.
// Exceptions the user allowed: scripts/demo-reset-conventions.sh, merging main
// into a feature branch, sibling worktrees, deleting merged branches, and `rm`
// of files git neither tracks nor ignores (files an agent created by mistake).
// It fails closed: a tool call it cannot read, or a crash of the hook, blocks the call.
//
// Known gap (open, same as the pr-self-review gate): it does not parse shell,
// so a command inside quotes or a wrapper passes — `bash -c "…"`, `sh -c`,
// `eval`, `"$(…)"`, backticks in quotes, quoted or escaped words ("rm", \rm,
// git "reset"), a line continuation, a variable. An agent writes `bash -c` and
// `"$(…)"` on its own, so this is a real hole, not only deliberate hiding. To
// be closed by porting the shell-aware command reader from the axiom-lab gate
// once it is verified there (one reader for both hooks).
//
// Known gap of the `rm` exception: "not ignored" is read from the .gitignore
// files on disk, and an agent can edit those with Write/Edit (a negation such as
// `!*.local` turns ignored local data into untracked files). `.env*`,
// `server/clones/` and `.git` stay refused whatever the ignore rules say.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';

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
  if (['reset', 'merge', 'rebase', 'stash', 'clean', 'tag', 'update-ref', 'symbolic-ref'].includes(sub)) return `git ${sub}`;
  // Anything that can move a remote-tracking ref would fake the merged check.
  if (['fetch', 'push'].includes(sub) && rest.some((a) => a.includes('refs/remotes') || /^\+/.test(a) || a === '.')) {
    return `git ${sub} writing a remote-tracking ref`;
  }
  if (sub === 'branch' && rest.some((a) => a === '-f' || a === '--force' || a === '-M' || a === '-C')) return 'git branch --force';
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

/** Words of a lone, plain command: one segment, no quotes, expansions, globs or redirects. */
function plainWords(command) {
  if (/[\n;&|`$<>(){}"'\\*?~[\]]/.test(command)) return null;
  if (/\bGIT_[A-Z_]+=/.test(command)) return null;
  return command.trim().split(/\s+/);
}

function projectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

function execGit(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8' });
  } catch {
    return null;
  }
}

function git(args) {
  return execGit(projectDir(), args);
}

/** The repository's own folder name, from the main worktree (not from a sibling session). */
function repoName() {
  const first = (git(['worktree', 'list', '--porcelain']) ?? '').split('\n')[0];
  return first.startsWith('worktree ') ? basename(first.slice('worktree '.length)) : basename(resolve(projectDir()));
}

/** The real path (symlinks such as macOS /var -> /private/var resolved), or null. */
function realPath(path) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

const TRACK = /^[a-z0-9][a-z0-9-]*$/;
const BRANCH = /^(feat|fix|refactor|docs|test|chore|perf|ci)\/[a-z0-9][a-z0-9-]*$/;

/** `../<repo>-<track>`: a sibling of the project folder, never inside it. */
function isSiblingPath(target) {
  const prefix = `../${repoName()}-`;
  return target.startsWith(prefix) && TRACK.test(target.slice(prefix.length));
}

/**
 * The worktree commands an agent may run (allowed by the user on 2026-11-29),
 * each only as a lone plain command:
 * - `git worktree add ../<repo>-<track> -b <type>/<slug> main|origin/main`: a
 *   sibling folder on a new branch cut from main;
 * - `git worktree remove ../<repo>-<track>`: only a sibling worktree whose
 *   branch is already merged into main (git itself refuses a dirty one).
 * Deleting a branch (`git branch -D`) stays the user's.
 */
function isAllowedSiblingWorktree(command) {
  const ws = plainWords(command);
  if (!ws || ws[0] !== 'git' || ws[1] !== 'worktree') return false;
  if (ws[2] === 'add') {
    return (
      ws.length === 7 && isSiblingPath(ws[3]) && ws[4] === '-b' && BRANCH.test(ws[5]) && ws[6] === 'main'
    );
  }
  if (ws[2] === 'remove' && ws.length === 4 && isSiblingPath(ws[3])) {
    const target = realPath(resolve(projectDir(), ws[3]));
    if (!target) return false;
    const list = git(['worktree', 'list', '--porcelain']) ?? '';
    const entry = list.split('\n\n').find((block) => realPath(block.split('\n')[0].replace(/^worktree /, '')) === target);
    const branch = entry?.match(/^branch refs\/heads\/(.+)$/m)?.[1];
    if (!branch || !BRANCH.test(branch)) return false;
    const merged = (git(['branch', '--merged', 'origin/main', '--format=%(refname:short)']) ?? '').split('\n');
    if (!merged.includes(branch)) return false;
    // `worktree remove` refuses tracked and untracked changes but deletes ignored
    // files (.env, local data) silently: allow it only when none is there but node_modules.
    // Options pinned on the command line, so a local config cannot hide entries.
    const status = execGit(target, [
      '-c', 'status.showUntrackedFiles=all', '-c', 'core.quotePath=false',
      'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching',
    ]);
    if (status === null) return false;
    const ignored = status.split('\0').filter((e) => e.startsWith('!! '));
    return ignored.every((e) => /(^|\/)node_modules\/$/.test(e.slice(3)));
  }
  return false;
}

/**
 * After a merge the agent cleans up (allowed by the user on 2026-11-29):
 * `git branch -d <branch>...` as a lone plain command, only for branches already
 * merged into origin/main, never main or the checked-out branch. `-d` (not `-D`)
 * also makes git itself refuse an unmerged branch. `-D` stays the user's.
 */
function isMergedBranchCleanup(command) {
  const ws = plainWords(command);
  if (!ws || ws[0] !== 'git' || ws[1] !== 'branch' || ws[2] !== '-d' || ws.length < 4) return false;
  const names = ws.slice(3);
  const merged = new Set((git(['branch', '--merged', 'origin/main', '--format=%(refname:short)']) ?? '').split('\n'));
  const current = currentBranch();
  return names.every((n) => /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(n) && n !== 'main' && n !== current && merged.has(n));
}

const RM_OPTIONS = new Set(['-r', '-R', '-f', '-rf', '-fr', '-Rf', '-fR']);
// Untracked but never the agent's to delete, even when not ignored.
const KEEP_PATHS = [/(^|\/)\.env[^/]*$/, /^server\/clones(\/|$)/, /^\.git(\/|$)/];

/**
 * One path an agent may delete: inside the project (symlinks resolved, the
 * path itself not a symlink), and every file under it untracked and not
 * ignored. A tracked file, an ignored one (`.env`, `node_modules`, local data)
 * or an empty folder keeps the deletion with the user.
 */
function isRemovableUntracked(path) {
  if (path.startsWith('-') || path.startsWith('/') || path.startsWith(':')) return false;
  if (path.split('/').some((seg) => seg === '..' || seg === '.')) return false;
  const root = realPath(projectDir());
  if (!root) return false;
  const target = resolve(root, path);
  let stat;
  try {
    stat = lstatSync(target);
  } catch {
    return false;
  }
  if (stat.isSymbolicLink()) return false;
  const real = realPath(target);
  if (!real?.startsWith(root + sep)) return false;
  const rel = relative(root, real);
  if (KEEP_PATHS.some((re) => re.test(rel))) return false;
  const tracked = git(['--literal-pathspecs', 'ls-files', '-z', '--', rel]);
  if (tracked === null || tracked !== '') return false;
  // Options pinned on the command line, so a local config cannot hide entries.
  const status = git([
    '--literal-pathspecs', '-c', 'status.showUntrackedFiles=all', '-c', 'core.quotePath=false',
    'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', rel,
  ]);
  if (status === null) return false;
  const entries = status.split('\0').filter(Boolean);
  // With --untracked-files=all every untracked file is listed one by one; an
  // entry ending in `/` is a nested repository or worktree git does not look
  // into, so its tracked files and .env would be deleted unseen.
  // KEEP_PATHS holds for every file under a folder too, not only for the path given.
  return (
    entries.length > 0 &&
    entries.every((e) => e.startsWith('?? ') && !e.endsWith('/') && !KEEP_PATHS.some((re) => re.test(e.slice(3))))
  );
}

/**
 * Deleting files an agent created by mistake (allowed by the user on 2026-12-06):
 * a lone plain `rm [-r|-f|-rf] <path>...`, only when every path is untracked
 * and not ignored. Tracked files can be restored from git; untracked ones
 * cannot, so the agent names every deleted file in its report.
 */
function isUntrackedRemoval(command) {
  const ws = plainWords(command);
  if (ws?.[0] !== 'rm') return false;
  let i = 1;
  while (i < ws.length && RM_OPTIONS.has(ws[i])) i++;
  if (ws[i] === '--') i++;
  const paths = ws.slice(i);
  return paths.length > 0 && paths.every(isRemovableUntracked);
}

function shellInProject(cwd) {
  if (typeof cwd !== 'string') return false;
  const here = realPath(cwd);
  return here !== null && here === realPath(projectDir());
}

export function blockedReason(command, cwd) {
  // The exceptions read paths and branches relative to the project, so they hold
  // only when the shell runs in the project root itself (not in client/, not elsewhere).
  if (shellInProject(cwd)) {
    if (isSoleMergeOfMain(command)) return null;
    if (isAllowedSiblingWorktree(command)) return null;
    if (isMergedBranchCleanup(command)) return null;
    if (isUntrackedRemoval(command)) return null;
  }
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
  if (typeof command === 'string') return { command, cwd: typeof call.cwd === 'string' ? call.cwd : null };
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
  const reason = blockedReason(call.command, call.cwd);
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
