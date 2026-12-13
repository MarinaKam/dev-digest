#!/usr/bin/env node
// PreToolUse hook (Bash): refuses commands that only the user runs in this
// project — file-system writes, destructive git, package installs. The agent
// gets the reason back and must hand the command to the user instead.
//
// Each shell segment (split on ; && || | newlines and $( / backticks) is
// checked by its first word, so `grep "rm -rf"` or `echo cp` are not blocked.
// Exceptions the user allowed: scripts/demo-reset-conventions.sh, merging main
// into a feature branch, sibling worktrees, deleting merged branches, `rm` of
// files git neither tracks nor ignores (files an agent created by mistake), the
// locked install of a package in a sibling worktree (isLockedInstall), and the
// copy of server/.env and client/.env into one (isEnvCopyToSibling).
// An installer is read past its options (installSubcommand), so an option in
// front of the subcommand (`pnpm --dir x add`) does not hide it.
// Env files stay out of git (envInGitReason): no forced add, no env file by name, and
// no add, commit or push while the repository holds one or would take one.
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
// Known gaps of the env and install checks: they see the state before the command, so one
// line that rewrites .gitignore, adds and commits passes (the push after it does not); a
// git alias from the config, `xargs git add -f` or a script can add a file; an env file
// under another name is not recognised; a push of a branch that is not checked out is
// judged by HEAD. User-level npm/pnpm config, and origin/main after a changed remote URL,
// are trusted.
//
// Known gap of the `rm` exception: "not ignored" is read from the .gitignore
// files on disk, and an agent can edit those with Write/Edit (a negation such as
// `!*.local` turns ignored local data into untracked files). `.env*`,
// `server/clones/` and `.git` stay refused whatever the ignore rules say.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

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
  // git also reads a destination `remotes/origin/main` as `refs/remotes/origin/main`.
  if (['fetch', 'push'].includes(sub) && rest.some((a) => a.includes('refs/remotes') || /:["']?remotes\//.test(a) || /^\+/.test(a) || a === '.')) {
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

function execGit(cwd, args, encoding = 'utf8') {
  try {
    return execFileSync('git', args, { cwd, encoding, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function git(args) {
  return execGit(projectDir(), args);
}

/** Paths of the registered worktrees; git lists the main one first. */
function worktreePaths() {
  return (git(['worktree', 'list', '--porcelain']) ?? '')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
}

/** The repository's own folder name, from the main worktree (not from a sibling session). */
function repoName() {
  const [main] = worktreePaths();
  return basename(main ?? resolve(projectDir()));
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

/** Real paths of the registered worktrees named `<repo>-<track>` next to the main one. */
function siblingWorktrees() {
  const [main, ...others] = worktreePaths().map(realPath);
  if (!main) return [];
  const prefix = `${basename(main)}-`;
  return others.filter(
    (path) =>
      path !== null &&
      dirname(path) === dirname(main) &&
      basename(path).startsWith(prefix) &&
      TRACK.test(basename(path).slice(prefix.length)),
  );
}

const PNPM_LOCKED = { command: 'pnpm install --frozen-lockfile', lockFile: 'pnpm-lock.yaml' };
const NPM_LOCKED = { command: 'npm ci', lockFile: 'package-lock.json' };
const LOCKED_INSTALLS = new Map([
  ['client', PNPM_LOCKED],
  ['server', PNPM_LOCKED],
  ['mcp-server', PNPM_LOCKED],
  ['evals', PNPM_LOCKED],
  ['reviewer-core', NPM_LOCKED],
  ['e2e', NPM_LOCKED],
]);

/** What stands at `path`, symlinks not followed: file | dir | other | null (nothing). */
function kindOf(path) {
  try {
    const stat = lstatSync(path);
    if (stat.isFile()) return 'file';
    return stat.isDirectory() ? 'dir' : 'other';
  } catch (error) {
    return error.code === 'ENOENT' ? null : 'other';
  }
}

// Everything in a package folder or in the repository root that decides what pnpm or
// npm installs and which hooks they run.
const INSTALL_CONFIG = [
  'package.json', 'package.json5', 'package.yaml', 'pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json',
  '.npmrc', 'pnpm-workspace.yaml', '.pnpmfile.cjs', '.pnpmfile.mjs', 'pnpmfile.js',
  // Its mere presence makes npm and pnpm run `node-gyp rebuild` on install.
  'binding.gyp',
];

/**
 * True when every INSTALL_CONFIG file of the package and of the root is, on disk and in
 * the index, what it is at the merge base with origin/main: present with the same bytes,
 * or absent. A frozen lock file alone does not prove that: an agent can edit
 * package.json and the lock file by hand so that they agree. The bytes on disk are
 * read here, so `skip-worktree` and `assume-unchanged` hide nothing.
 */
function isInstallConfigApproved(worktree, pkg) {
  const gitRaw = (args, encoding) => execGit(worktree, ['--no-replace-objects', ...args], encoding);
  // The full ref name: a local branch `origin/main` would win over the short one.
  const base = gitRaw(['merge-base', 'refs/remotes/origin/main', 'HEAD'])?.trim();
  if (!base) return false;
  const files = [...INSTALL_CONFIG.map((name) => `${pkg}/${name}`), ...INSTALL_CONFIG];
  const staged = gitRaw(['diff', '--cached', '--name-only', '-z', base, '--', ...files]);
  const tree = gitRaw(['ls-tree', '-z', base, '--', ...files]);
  if (staged !== '' || tree === null) return false;
  const approved = new Map(
    tree.split('\0').filter(Boolean).map((entry) => {
      const [meta, path] = entry.split('\t');
      const [mode, , id] = meta.split(' ');
      return [path, { mode, id }];
    }),
  );
  const unchanged = files.every((file) => {
    const onDisk = join(worktree, file);
    const entry = approved.get(file);
    if (!entry) return kindOf(onDisk) === null;
    if (!entry.mode.startsWith('100') || kindOf(onDisk) !== 'file') return false;
    const blob = gitRaw(['cat-file', 'blob', entry.id], 'buffer');
    return blob?.equals(readFileSync(onDisk)) ?? false;
  });
  if (!unchanged) return false;
  // pnpm also takes the nearest pnpm-workspace.yaml above the repository.
  for (let dir = dirname(worktree); ; dir = dirname(dir)) {
    if (kindOf(join(dir, 'pnpm-workspace.yaml')) !== null) return false;
    if (dir === dirname(dir)) return true;
  }
}

/**
 * The one install an agent may run (allowed by the user on 2026-12-12): the
 * locked install of a package in a sibling worktree, so a run there needs no
 * user. Only the exact command, either alone with the shell in the package
 * folder, or as `cd <package folder> && <install>` with a plain path (no `..`,
 * quotes or expansion). The folder must really be `<sibling worktree>/<package>`,
 * hold its own lock file, and have no symlinked `node_modules`, through which
 * the install would write into another checkout. The dependencies must be the ones
 * already on origin/main (isInstallConfigApproved). `npm ci` is npm's frozen install:
 * it fails when package.json and the lock file disagree and never writes the lock file.
 */
function isLockedInstall(command, cwd) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return false;
  const viaCd = command.match(/^cd ([A-Za-z0-9_./][A-Za-z0-9_./-]*) && (.+)$/);
  const install = viaCd ? viaCd[2] : command;
  const folder = viaCd ? viaCd[1] : '';
  if (folder.split('/').some((seg) => seg === '..' || seg === '.')) return false;
  // With CDPATH set, a relative `cd` may land in a folder this check does not see.
  if (viaCd && !isAbsolute(folder) && process.env.CDPATH) return false;
  const here = realPath(resolve(cwd, folder));
  if (!here) return false;
  const locked = LOCKED_INSTALLS.get(basename(here));
  if (install !== locked?.command) return false;
  if (!siblingWorktrees().includes(dirname(here))) return false;
  if (kindOf(join(here, locked.lockFile)) !== 'file') return false;
  if (![null, 'dir'].includes(kindOf(join(here, 'node_modules')))) return false;
  return isInstallConfigApproved(dirname(here), basename(here));
}

// The root `.env` holds only a GitHub token the runs do not need, so it is not here.
const ENV_PACKAGES = ['server', 'client'];
const PLAIN_PATH = /^[A-Za-z0-9_./][A-Za-z0-9_./-]*$/;

/**
 * The file a path operand names, its folder resolved to the real one, or null.
 * `..` is accepted only at the start of a relative path: behind a symlinked
 * folder the system would resolve it to another place than its spelling says.
 */
function realOperand(path, cwd) {
  if (!PLAIN_PATH.test(path) || path.endsWith('/')) return null;
  const segments = path.split('/');
  const inner = isAbsolute(path) ? segments : segments.slice(segments.findIndex((seg) => seg !== '..'));
  if (inner.some((seg) => seg === '..' || seg === '.')) return null;
  const base = realPath(cwd);
  if (!base) return null;
  const target = resolve(base, path);
  const folder = realPath(dirname(target));
  return folder && join(folder, basename(target));
}

/**
 * The one copy an agent may make (allowed by the user on 2026-12-12):
 * `cp -n <main checkout>/<server|client>/.env <sibling worktree>/<same>/.env`
 * as a lone plain command, so a run in a worktree has its keys without anyone
 * reading them. The source is the real file, the destination does not exist, and git
 * confirms in that worktree that it ignores the destination and does not track it.
 */
function isEnvCopyToSibling(command, cwd) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return false;
  const ws = plainWords(command);
  if (ws?.length !== 4 || ws[0] !== 'cp' || ws[1] !== '-n') return false;
  const source = realOperand(ws[2], cwd);
  const target = realOperand(ws[3], cwd);
  const main = realPath(worktreePaths()[0] ?? '');
  if (!source || !target || !main) return false;
  const pkg = ENV_PACKAGES.find((name) => source === join(main, name, '.env'));
  if (!pkg || kindOf(source) !== 'file' || kindOf(target) !== null) return false;
  const worktree = siblingWorktrees().find((path) => target === join(path, pkg, '.env'));
  if (!worktree) return false;
  // `check-ignore -q` prints nothing and exits 0 only for an ignored path; any failure is null.
  return (
    execGit(worktree, ['check-ignore', '-q', '--', `${pkg}/.env`]) === '' &&
    execGit(worktree, ['ls-files', '-z', '--', `${pkg}/.env`]) === ''
  );
}

/** An env file by its name; `.env.example` holds no secret and is tracked on purpose. */
function isEnvFile(path) {
  return /(^|[/:)])\.env(\.[^/]*)?$/i.test(path) && !/(^|[/:)])\.env\.example$/i.test(path);
}

/**
 * Why git in `dir` must not add, commit or push now, or null: an env file is in the index or
 * in HEAD (commit, push), in a commit not pushed yet (push), or untracked and not ignored, so
 * that the next `git add` takes it. Reads the state, so a changed .gitignore hides nothing.
 */
function envFileInRepo(dir, sub) {
  const unclear = `\`git ${sub}\`, and the guard cannot tell in which repository or what it holds (use a plain path and no GIT_* variables)`;
  const root = dir && execGit(dir, ['rev-parse', '--show-toplevel'])?.replace(/\n$/, '');
  if (!root) return unclear;
  const lists = [['ls-files', '-z', '--others', '--exclude-standard']];
  if (sub !== 'add') {
    lists.push(['ls-files', '-z']);
    if (execGit(root, ['rev-parse', '--verify', '-q', 'HEAD']) !== null) {
      lists.push(['ls-tree', '-r', '-z', '--name-only', 'HEAD']);
      if (sub === 'push') {
        lists.push([
          'log', '-m', '--no-renames', '--diff-filter=AM', '--format=', '--name-only', '-z', 'HEAD', '--not', '--remotes',
        ]);
      }
    }
  }
  for (const args of lists) {
    const output = execGit(root, args);
    if (output === null) return unclear;
    const file = output.split(/[\0\n]/).find(isEnvFile);
    if (file) return `\`git ${sub}\` while an env file is in git or would get into it: ${file}`;
  }
  return null;
}

/** One word per quoted string or escaped space, so a value or a message is not read as options. */
function joinQuoted(segment) {
  return segment.replace(/"[^"]*"|'[^']*'|\\\s/g, (part) => part.replace(/\s/g, '\u0001'));
}

/** The folder a `cd` or `git -C` leads to from `dir`, or null when its spelling does not tell. */
function folderAfter(dir, path) {
  if (!path || !/^[A-Za-z0-9_./@+][A-Za-z0-9_./@+-]*$/.test(path)) return null;
  if (!isAbsolute(path) && (!dir || process.env.CDPATH)) return null;
  return realPath(resolve(dir ?? '/', path));
}

const SEPARATORS = /(&&|\|\||;|\||\n|\$\(|`|(?<![<>&])&(?![>&\d]))/;

/**
 * Why a command could bring an env file into git, or null. It follows `cd` and `git -C`
 * to the repository each git call runs in; a place it cannot follow counts as unknown,
 * and an unknown repository blocks `git add`, `git commit` and `git push`.
 */
function envInGitReason(command, cwd) {
  let dir = typeof cwd === 'string' && isAbsolute(cwd) ? realPath(cwd) : null;
  let subshell = false;
  const parts = command.split(SEPARATORS);
  for (let i = 0; i < parts.length; i += 2) {
    const text = joinQuoted(parts[i]);
    subshell ||= /^[\s{]*\(/.test(text);
    const inner = text.replace(/^[\s({]+/, '');
    const ws = words(inner).map((w) => w.replace(/["'\\]/g, '').replace(/[)}]+$/, ''));
    const cmd = ws[0]?.replace(/^.*\//, '');
    if (/(^|\s)GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)=/.test(inner)) dir = null;
    if (['cd', 'pushd', 'popd'].includes(cmd)) {
      const ownShell = ['$(', '`', '|'].includes(parts[i - 1]) || ['|', '&'].includes(parts[i + 1]);
      dir = ownShell || cmd === 'popd' ? null : folderAfter(dir, ws[1]);
    } else if (cmd === 'git') {
      const reason = envInGitCall(ws.slice(1), dir);
      if (reason) return reason;
    }
    if (subshell && inner.includes(')')) {
      dir = null;
      subshell = false;
    }
  }
  return null;
}

function envInGitCall(callArgs, startDir) {
  const args = [...callArgs];
  let dir = startDir;
  while (args[0]?.startsWith('-')) {
    const opt = args.shift();
    if (opt === '-C') dir = folderAfter(dir, args.shift());
    if (/^--(git-dir|work-tree|bare)(=|$)/.test(opt)) dir = null;
    if (['--git-dir', '--work-tree', '--namespace', '--attr-source'].includes(opt)) args.shift();
    if (opt === '-c' || /^--config-env(=|$)/.test(opt)) {
      const setting = (opt.includes('=') ? opt.slice(opt.indexOf('=') + 1) : args.shift()) ?? '';
      if (/^alias\./i.test(setting)) return 'a git alias set on the command line hides the command it runs';
      if (/^core\.worktree/i.test(setting)) dir = null;
    }
  }
  const sub = args[0] === 'stage' ? 'add' : args[0];
  const rest = args.slice(1);
  if (sub === 'update-index') {
    return rest.some((a) => /^--add?$/.test(a) || a === '--index-info') ? '`git update-index --add` puts a file into git unchecked' : null;
  }
  if (!['add', 'commit', 'push'].includes(sub)) return null;
  if (sub === 'add') {
    const options = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest;
    // git accepts an abbreviated `--force`, and `-f` inside a cluster such as `-Af`.
    if (options.some((a) => /^--f(o(r(ce?)?)?)?$/.test(a) || /^-[A-Za-z]*f/.test(a))) return '`git add --force` takes ignored files, env files among them';
    const env = rest.find(isEnvFile);
    if (env) return `\`git add\` of an env file: ${env}`;
  }
  return envFileInRepo(dir, sub);
}

/** True when `<worktree>/<file>` is an env copy byte-identical to the one in the main checkout. */
function isUnchangedEnvCopy(worktree, file) {
  if (!ENV_PACKAGES.some((pkg) => file === `${pkg}/.env`)) return false;
  const main = realPath(worktreePaths()[0] ?? '');
  if (!main) return false;
  const copy = join(worktree, file);
  const original = join(main, file);
  if (kindOf(copy) !== 'file' || kindOf(original) !== 'file') return false;
  try {
    return readFileSync(copy).equals(readFileSync(original));
  } catch {
    return false;
  }
}

/**
 * Ignored files a worktree may be removed with: output a command rebuilds, at
 * the root or in a package, and that checkout's self-review verdict and log.
 * Anything else (`demo/`, `clones/`, handoff files, a `.env*` that is not an
 * unchanged copy) would be lost.
 */
const REBUILDABLE = [
  /(^|\/)node_modules\/$/,
  /^([^/]+\/)?(\.next|dist|coverage)\/$/,
  /^([^/]+\/)?[^./][^/]*\.tsbuildinfo$/,
  /^\.claude\/\.pr-self-review\.(json|log)$/,
];

/**
 * The worktree commands an agent may run (allowed by the user on 2026-11-29),
 * each only as a lone plain command:
 * - `git worktree add ../<repo>-<track> -b <type>/<slug> main|origin/main`: a
 *   sibling folder on a new branch cut from main;
 * - `git worktree remove ../<repo>-<track>`: only a sibling worktree whose
 *   branch is already merged into main (git itself refuses a dirty one) and
 *   whose ignored files are all REBUILDABLE or unchanged env copies.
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
    // files (.env, local data) silently: allow it only when none of them would be lost.
    // Options pinned on the command line, so a local config cannot hide entries.
    const status = execGit(target, [
      '-c', 'status.showUntrackedFiles=all', '-c', 'core.quotePath=false',
      'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching',
    ]);
    if (status === null) return false;
    const ignored = status.split('\0').filter((e) => e.startsWith('!! ')).map((e) => e.slice(3));
    return ignored.every((file) => REBUILDABLE.some((re) => re.test(file)) || isUnchangedEnvCopy(target, file));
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

/**
 * The install or remove subcommand an installer call runs, or null. Options may
 * stand before it (`pnpm --dir server add x`). Whether an option takes the next
 * word as its value is not known here, so both readings are checked: that word
 * and the one after it. A quoted or escaped space does not end a word.
 */
function installSubcommand(segment) {
  const [first, ...rest] = words(joinQuoted(segment).replace(/^[\s({]+/, ''));
  const cmd = first?.replace(/^.*\//, '');
  if (!cmd || !Object.hasOwn(INSTALLERS, cmd)) return null;
  let mayBeValue = false;
  for (const word of rest) {
    if (word.startsWith('-')) {
      mayBeValue = !word.includes('=');
      continue;
    }
    const sub = word.replace(/[)}&<>].*$/, '');
    if (INSTALLERS[cmd].includes(sub)) return `${cmd} ${sub}`;
    if (!mayBeValue) return null;
    mayBeValue = false;
  }
  return null;
}

export function blockedReason(command, cwd) {
  if (isLockedInstall(command, cwd)) return null;
  if (isEnvCopyToSibling(command, cwd)) return null;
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
    const install = installSubcommand(segment);
    if (install) return `\`${install}\` installs or removes packages`;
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
    'Use the Write/Edit tools for file content. An agent may install only locked dependencies, in a sibling ' +
    'worktree: `cd <package folder> && pnpm install --frozen-lockfile` (`npm ci` in reviewer-core and e2e) ' +
    'while the package files are the ones on origin/main, ' +
    'and copy server/.env or client/.env there with `cp -n <main checkout file> <worktree file>`.'
  );
}

/** Not a command to hand over: it would put a secret into git, or only its spelling is unclear. */
function envRefusal(reason) {
  return (
    `Blocked: ${reason}. An env file must never reach git: do not hand this command to the user and do not force it. ` +
    'If an env file is named, unstage it or ignore it again; when it is already committed, stop and tell the user. ' +
    'If the repository is unclear, run the git command on its own, with a plain path in `cd` or `git -C`.'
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
  if (reason) {
    writeDeny(userOnlyReason(reason));
    return;
  }
  const envReason = envInGitReason(call.command, call.cwd);
  if (envReason) writeDeny(envRefusal(envReason));
}

// Any exception blocks the call: exit 2 is a block for Claude Code, every other non-zero
// exit would let the call run.
try {
  main();
} catch (error) {
  process.stderr.write(`user-only command guard failed (${error?.message}); the command is blocked.\n`);
  process.exitCode = 2;
}
