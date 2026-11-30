#!/usr/bin/env node
// PreToolUse hook (Bash) for a subagent's frontmatter: lets the agent run only
// commands on an allowlist, so an agent whose role forbids writes cannot change
// files through the shell.
//
// It does not try to understand shell. Anything that needs real parsing is
// refused: `$` (expansion, `$(...)`), backticks, `<`, `>` (except the exact
// words `2>&1`, `2>/dev/null`, `>/dev/null`), `(`, `)`, `\`, `;`, a single `&`
// and newlines. What is left is split on `&&`, `||` and `|`; the first word of
// every segment must be an allowed command (case-sensitive, so `RM` or `GIT`
// is refused), and options that make an allowed command write or run another
// program are refused too.
//
// Profiles (first argument):
//   read   — read-only inspection and git history
//   checks — read + the packages' existing checks (pnpm/npm typecheck, lint, test)
//
// Usage in .claude/agents/<name>.md:
//   hooks:
//     PreToolUse:
//       - matcher: "Bash"
//         hooks:
//           - type: command
//             command: node "${CLAUDE_PROJECT_DIR}/.claude/hooks/agent-bash-guard.mjs" read
//
// Fails closed: an unknown profile, unreadable input or an internal error blocks.
// Known limit: a command that runs project code (a test runner) executes that
// code with full rights; only an OS sandbox closes that.
import { readFileSync } from 'node:fs';

function block(reason) {
  process.stderr.write(`agent-bash-guard: ${reason}\n`);
  process.exit(2);
}

process.on('uncaughtException', (err) => block(`internal error (${err.message}); command refused.`));

const SAFE_REDIRECTS = new Set(['2>&1', '2>/dev/null', '>/dev/null']);
const FORBIDDEN_CHARS = /[$`<>()\\;\n\r]/;

const READ_COMMANDS = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'pwd', 'echo', 'printf', 'cut', 'tr', 'uniq',
  'diff', 'basename', 'dirname', 'realpath', 'stat', 'du', 'grep', 'rg',
  'find', 'sort', 'jq', 'cd', 'git', 'true',
]);
const CHECK_COMMANDS = new Set(['pnpm', 'npm']);

const GIT_SUBCOMMANDS = new Set([
  'log', 'show', 'blame', 'diff', 'grep', 'status', 'rev-parse', 'ls-files',
  'merge-base', 'cat-file', 'shortlog', 'describe',
]);
const PACKAGE_SCRIPTS = new Set(['typecheck', 'lint', 'lint:arch', 'test']);

/**
 * Options that make an otherwise read-only command write files or run a program.
 * `short`: letters refused anywhere in a short-option cluster (`-ro` holds `o`).
 * `long`: long options refused under any abbreviation git-style parsers accept
 * (`--outp` means `--output`). `words`: exact single-dash words (find).
 */
const PASSTHROUGH = {
  // vitest and biome options passed through pnpm/npm
  short: 'ucr',
  long: ['--update', '--outputFile', '--coverage', '--config', '--root', '--write', '--fix', '--apply', '--apply-unsafe', '--unsafe'],
};
const FORBIDDEN_OPTIONS = {
  git: { short: 'O', long: ['--output', '--open-files-in-pager', '--ext-diff'] },
  find: { words: ['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprint0', '-fprintf', '-fls'] },
  sort: { short: 'o', long: ['--output', '--compress-program'] },
  rg: { short: 'z', long: ['--pre', '--pre-glob', '--search-zip'] },
  pnpm: PASSTHROUGH,
  npm: PASSTHROUGH,
};

/** The forbidden option `arg` stands for, or undefined. */
function forbiddenOption(cmd, arg) {
  const rule = FORBIDDEN_OPTIONS[cmd];
  if (!rule) return undefined;
  if (rule.words?.includes(arg)) return arg;
  if (arg.startsWith('--')) {
    const name = arg.split('=')[0];
    if (name.length < 3) return undefined;
    // An abbreviation (`--outp` → `--output`) or an extension of a denied
    // option (`--outputFile.json`, `--coverage.reportsDirectory`, `--write-all`).
    return rule.long?.find((opt) => opt.startsWith(name) || name.startsWith(opt));
  }
  if (arg.startsWith('-') && rule.short) {
    const letter = [...arg.slice(1)].find((ch) => rule.short.includes(ch));
    return letter ? `-${letter}` : undefined;
  }
  return undefined;
}

/** Splits on whitespace and the operators && || |, honouring '…' and "…". */
function tokenize(command) {
  const segments = [[]];
  let word = '';
  let inWord = false;
  let quote = null;
  const endWord = () => {
    if (inWord) segments[segments.length - 1].push(word);
    word = '';
    inWord = false;
  };
  for (let i = 0; i < command.length; i += 1) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
      continue;
    }
    if (c === ' ' || c === '\t') {
      endWord();
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === '&&' || two === '||') {
      endWord();
      segments.push([]);
      i += 1;
      continue;
    }
    if (c === '|') {
      endWord();
      segments.push([]);
      continue;
    }
    if (c === '&') block('a background `&` is not allowed.');
    word += c;
    inWord = true;
  }
  if (quote) block('unbalanced quote; command refused.');
  endWord();
  return segments;
}

function checkSegment(words, allowed) {
  if (words.length === 0) block('empty command segment; command refused.');
  const [cmd, ...args] = words;
  if (!allowed.has(cmd)) block(`\`${cmd}\` is not an allowed command for this agent.`);

  for (const arg of args) {
    const bad = forbiddenOption(cmd, arg);
    if (bad) block(`\`${cmd} ${arg}\` (${bad}) can write files or run another program; command refused.`);
  }

  if (cmd === 'git') {
    let i = 0;
    while (i < args.length && args[i].startsWith('-')) {
      if (args[i] !== '-C') block(`git option \`${args[i]}\` before the subcommand is not allowed.`);
      i += 2; // -C <dir>
    }
    const sub = args[i];
    if (!GIT_SUBCOMMANDS.has(sub)) block(`\`git ${sub ?? ''}\` is not a read-only git command.`);
  }

  if (cmd === 'pnpm') {
    const [first, second, third] = args;
    const script = first === 'run' ? second : first;
    const ok =
      PACKAGE_SCRIPTS.has(script) ||
      (first === 'exec' && second === 'vitest' && third === 'run') ||
      (first === 'exec' && second === 'biome' && (third === 'lint' || third === 'check'));
    if (!ok) block(`\`pnpm ${args.join(' ')}\` is not an allowed check.`);
  }

  if (cmd === 'npm') {
    const [first, second] = args;
    const ok = first === 'test' || (first === 'run' && PACKAGE_SCRIPTS.has(second));
    if (!ok) block(`\`npm ${args.join(' ')}\` is not an allowed check.`);
  }
}

const profile = process.argv[2];
const allowed =
  profile === 'read' ? READ_COMMANDS :
  profile === 'checks' ? new Set([...READ_COMMANDS, ...CHECK_COMMANDS]) :
  block(`unknown profile "${profile ?? ''}"; command refused.`);

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  block('could not read the tool call; command refused.');
}

const command = input?.tool_input?.command;
if (typeof command !== 'string' || command.trim() === '') block('tool call has no command; command refused.');

const stripped = command
  .split(/[ \t]+/)
  .filter((w) => !SAFE_REDIRECTS.has(w))
  .join(' ');
if (FORBIDDEN_CHARS.test(stripped)) {
  block('the command uses $, backticks, redirection, parentheses, `\\`, `;` or a newline; only simple commands are allowed.');
}

for (const segment of tokenize(stripped)) checkSegment(segment, allowed);
process.exit(0);
