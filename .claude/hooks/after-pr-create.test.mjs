// Run: node --test .claude/hooks/after-pr-create.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { contextFor } from './after-pr-create.mjs';

const call = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });

test('a gh pr create call gets the next steps as context', () => {
  const out = contextFor(call('gh pr create --repo MarinaKam/dev-digest --base main --title x --body-file b.md'));
  assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(out.hookSpecificOutput.additionalContext, /VIDEO_LINK_HERE/);
  assert.match(out.hookSpecificOutput.additionalContext, /pr-cost\.mjs --pr <number> --wait 20 --fill/);
});

test('a chained gh pr create is seen', () => {
  assert.ok(contextFor(call('git push -u origin feat/x && gh pr create --fill')));
});

test('a commit message that names gh pr create is not a call', () => {
  assert.equal(contextFor(call('git commit -m "blocks git push and gh pr create until a demo"')), null);
  assert.equal(contextFor(call('git status')), null);
});

test('other commands and unreadable input get nothing', () => {
  assert.equal(contextFor(call('gh pr view 30')), null);
  assert.equal(contextFor(call('echo ghpr create')), null);
  assert.equal(contextFor('not json'), null);
  assert.equal(contextFor(JSON.stringify({ tool_input: {} })), null);
});

test('the CLI prints JSON for a pr create and nothing otherwise', () => {
  const script = fileURLToPath(new URL('./after-pr-create.mjs', import.meta.url));
  const hit = execFileSync('node', [script], { input: call('gh pr create --fill'), encoding: 'utf8' });
  assert.match(JSON.parse(hit).hookSpecificOutput.additionalContext, /COST_HERE/);
  assert.equal(execFileSync('node', [script], { input: call('ls'), encoding: 'utf8' }), '');
});
