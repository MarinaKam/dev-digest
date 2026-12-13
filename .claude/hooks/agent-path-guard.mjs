#!/usr/bin/env node
// PreToolUse hook (Write|Edit) for a subagent's frontmatter: allows a write only
// when the target file, relative to the project root, matches one of the regular
// expressions passed as arguments. Everything else is blocked with exit code 2,
// and the reason goes back to the agent on stderr.
//
// Usage in .claude/agents/<name>.md:
//   hooks:
//     PreToolUse:
//       - matcher: "Write|Edit"
//         hooks:
//           - type: command
//             command: node "${CLAUDE_PROJECT_DIR}/.claude/hooks/agent-path-guard.mjs" '^docs/plans/[^/]+\.md$'
//
// Fails closed: no pattern, unreadable input, a path outside the project or a
// symlinked parent that leaves it all block the call.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

function block(reason) {
  process.stderr.write(`agent-path-guard: ${reason}\n`);
  process.exit(2);
}

// Any unexpected error must block: exit code 1 would not stop a PreToolUse call.
process.on('uncaughtException', (err) => block(`internal error (${err.message}); write refused.`));

const patterns = process.argv.slice(2);
if (patterns.length === 0) block('no allowed path pattern configured; write refused.');

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  block('could not read the tool call; write refused.');
}

const filePath = input?.tool_input?.file_path;
if (typeof filePath !== 'string' || filePath === '') block('tool call has no file_path; write refused.');

const root = realpathSync(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
const target = isAbsolute(filePath) ? filePath : resolve(input.cwd || root, filePath);

// A symlink as the target itself would let the write land elsewhere: refuse it.
let leafIsLink = false;
try {
  leafIsLink = lstatSync(target).isSymbolicLink();
} catch {
  // The file does not exist yet: nothing to follow.
}
if (leafIsLink) block(`${filePath} is a symlink; write refused.`);

// Resolve symlinks in the nearest existing ancestor so a link cannot lead outside.
let ancestor = dirname(target);
while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
const realTarget = resolve(realpathSync(ancestor), relative(ancestor, target));

if (realTarget !== root && !realTarget.startsWith(root + sep)) {
  block(`${filePath} is outside the project; write refused.`);
}

const rel = relative(root, realTarget).split(sep).join('/');
let allowed = false;
for (const p of patterns) {
  let re;
  try {
    re = new RegExp(p);
  } catch {
    block(`invalid pattern ${p}; write refused.`);
  }
  if (re.test(rel)) allowed = true;
}

if (!allowed) {
  block(`${rel} is not a path this agent may write (allowed: ${patterns.join(', ')}). Report the change instead of making it.`);
}
process.exit(0);
