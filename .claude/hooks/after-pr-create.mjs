#!/usr/bin/env node
// PostToolUse hook (Bash): after a `gh pr create` the session is told, as context, what
// fills the rest of the pull request description: the demo video and screenshots, then
// the review cost. It writes nothing and never blocks; an unreadable call is ignored.
import { readFileSync } from 'node:fs';

export const PR_CREATE = /(^|[;&|(\s])gh\s+pr\s+create\b/;

export const NEXT_STEPS = [
  'This pull request description still holds the placeholders VIDEO_LINK_HERE and COST_HERE when it came from .github/pull_request_template.md.',
  'Video and screenshots: the demo-video skill, section "Attach to the pull request", uploads demo/<scenario>/*.mp4 and *.png through the chrome_devtools MCP and fills VIDEO_LINK_HERE with .claude/skills/pr-self-review/scripts/pr-body.mjs.',
  'Cost: once the user has started the DevDigest review of this PR, `node .claude/skills/pr-self-review/scripts/pr-cost.mjs --pr <number> --wait 20 --fill` waits for its runs and replaces the "Cost of this PR" section.',
].join('\n');

export function contextFor(stdin) {
  let call;
  try {
    call = JSON.parse(stdin);
  } catch {
    return null;
  }
  const command = call?.tool_input?.command;
  if (typeof command !== 'string' || !PR_CREATE.test(command)) return null;
  return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: NEXT_STEPS } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = contextFor(readFileSync(0, 'utf8'));
  if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
}
