import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillPlaceholder, replaceSection } from './pr-body-lib.mjs';

const body = ['## Screenshots / Demo', 'VIDEO_LINK_HERE', '', '- [x] Screencast', '', '## Cost of this PR', 'COST_HERE'].join('\n');

test('fillPlaceholder replaces the one placeholder line and keeps the rest', () => {
  const out = fillPlaceholder(body, 'VIDEO_LINK_HERE', 'https://github.com/user-attachments/assets/x\n');
  assert.equal(out.split('\n')[1], 'https://github.com/user-attachments/assets/x');
  assert.equal(out.split('\n').length, body.split('\n').length);
});

test('fillPlaceholder refuses a body without the placeholder (already filled)', () => {
  assert.throws(() => fillPlaceholder('## Demo\nhttps://x', 'VIDEO_LINK_HERE', 'y'), /filled already/);
});

test('fillPlaceholder refuses a placeholder on two lines', () => {
  assert.throws(() => fillPlaceholder('A\nA', 'A', 'y'), /2 lines/);
});

test('fillPlaceholder ignores the placeholder inside a longer line', () => {
  assert.throws(() => fillPlaceholder('see VIDEO_LINK_HERE below', 'VIDEO_LINK_HERE', 'y'), /no line/);
});

test('replaceSection swaps the last section, heading included', () => {
  const out = replaceSection(body, 'Cost of this PR', '## Cost of this PR\n\n**cost:** $0.05\n');
  assert.ok(out.endsWith('## Cost of this PR\n\n**cost:** $0.05'));
  assert.ok(out.includes('VIDEO_LINK_HERE'));
  assert.ok(!out.includes('COST_HERE'));
});

test('replaceSection keeps the sections after the replaced one', () => {
  const out = replaceSection(`${body}\n\n## After\ntext`, 'Cost of this PR', '## Cost of this PR\nnew');
  assert.ok(out.includes('## Cost of this PR\nnew\n\n## After\ntext'));
});

test('replaceSection appends a missing section', () => {
  assert.equal(replaceSection('## A\nx\n', 'Cost of this PR', '## Cost of this PR\ny'), '## A\nx\n\n## Cost of this PR\ny\n');
});
