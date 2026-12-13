#!/usr/bin/env node
// PostToolUse hook (Bash): after a `git commit` that changed code of a module, while the
// branch holds no new entry in that module's INSIGHTS.md, the session is told to run the
// engineering-insights skill, so nobody has to ask for it. It writes nothing and never
// blocks: anything it cannot read is ignored.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

/** Deepest folder first: a file belongs to the first module whose folder holds it. */
const MODULES = ['server/src/modules/repo-intel', 'server', 'client', 'reviewer-core', 'mcp-server', 'e2e', 'evals'];
const NOT_CODE = /\.md$|(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/;
const COMMIT = /(?:^|[;&|\n(])\s*git(?:\s+-C\s+(\S+))?\s+commit\b/;

/** The folder the commit ran in: the shell's, moved by a leading `cd <path>` and by `git -C`. */
function commitFolder(command, cwd) {
  // Quoted text is blanked, so a message that names the command is not a call.
  const match = command.replace(/"[^"]*"|'[^']*'/g, '""').match(COMMIT);
  if (!match) return null;
  const moves = [command.match(/^\s*cd\s+([^\s;&|"']+)/)?.[1], match[1]].filter(Boolean);
  return moves.reduce((dir, path) => (isAbsolute(path) ? path : resolve(dir, path)), cwd);
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .filter(Boolean);
}

const moduleOf = (path) => MODULES.find((folder) => path.startsWith(`${folder}/`));

/** Modules whose code the last commit changed and whose INSIGHTS.md the branch left as it was. */
export function modulesWithoutInsight(cwd) {
  const [base] = git(cwd, 'merge-base', 'refs/remotes/origin/main', 'HEAD');
  const branch = new Set(git(cwd, 'diff', '--name-only', base, 'HEAD'));
  const lastCommit = git(cwd, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD');
  const touched = new Set(lastCommit.filter((path) => !NOT_CODE.test(path)).map(moduleOf).filter(Boolean));
  return MODULES.filter((folder) => touched.has(folder) && !branch.has(`${folder}/INSIGHTS.md`));
}

export function contextFor(stdin) {
  try {
    const call = JSON.parse(stdin);
    const folder = commitFolder(call.tool_input.command, call.cwd);
    const modules = folder ? modulesWithoutInsight(folder) : [];
    if (modules.length === 0) return null;
    const files = modules.map((name) => `${name}/INSIGHTS.md`).join(', ');
    return {
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext:
          `This branch changes code without a new entry in: ${files}. Before the pull request, run the ` +
          'engineering-insights skill yourself and record what the code does not show. If there is nothing ' +
          'a future session would have to relearn, write nothing. Do not ask the user about it.',
      },
    };
  } catch {
    return null;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = contextFor(readFileSync(0, 'utf8'));
  if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
}
