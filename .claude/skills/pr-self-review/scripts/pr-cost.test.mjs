// Run: node --test ".claude/skills/pr-self-review/scripts/*.test.mjs"
// Pure-logic tests for the cost report, plus one CLI run on a throwaway projects folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { aggregate, costOf, MAIN_SESSION, parseLine, render, SUBSCRIPTION_NOTE } from './pr-cost-lib.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'pr-cost.mjs');

function line({ id = 'msg_1', model = 'claude-opus-5-5', branch = 'feat/x', ts = '2026-12-01T10:00:00Z', usage, text = 'hello' } = {}) {
  return JSON.stringify({
    type: 'assistant',
    gitBranch: branch,
    timestamp: ts,
    requestId: `req_${id}`,
    message: {
      id,
      model,
      content: [{ type: 'text', text }],
      usage: usage ?? { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 },
    },
  });
}
const entry = (l, agent = MAIN_SESSION) => ({ agent, record: parseLine(l) });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('a message id written twice counts once, keeping the final copy', () => {
  const partial = line({ usage: { input_tokens: 1000, output_tokens: 10 } });
  const final = line({ usage: { input_tokens: 1000, output_tokens: 100 } });
  const r = aggregate([entry(partial), entry(final), entry(final)], { branch: 'feat/x' });
  assert.equal(r.messages, 1);
  assert.equal(r.tokens.output, 100);
});

test('requestId is the fallback key when message.id is missing', () => {
  const o = JSON.parse(line());
  delete o.message.id;
  const l = JSON.stringify(o);
  assert.equal(aggregate([entry(l), entry(l)], { branch: 'feat/x' }).messages, 1);
});

test('other branches and times before --since are dropped', () => {
  const entries = [
    entry(line({ id: 'a', branch: 'feat/x' })),
    entry(line({ id: 'b', branch: 'feat/other' })),
    entry(line({ id: 'c', branch: 'feat/x', ts: '2026-11-01T00:00:00Z' })),
  ];
  assert.equal(aggregate(entries, { branch: 'feat/x' }).messages, 2);
  assert.equal(aggregate(entries, { branch: 'feat/x', since: '2026-12-01T00:00:00Z' }).messages, 1);
});

test('5m and 1h cache writes are priced separately', () => {
  const l = line({
    usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 2_000_000, cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 } },
  });
  const r = aggregate([entry(l)], { branch: 'feat/x' });
  assert.equal(r.tokens.cacheWrite5m, 1_000_000);
  assert.equal(r.tokens.cacheWrite1h, 1_000_000);
  near(r.cost_usd, 5 + 8); // Opus: 5 per MTok for 5m, 8 for 1h
});

test('without a cache split the whole write is priced as 5m', () => {
  const rec = parseLine(line({ usage: { cache_creation_input_tokens: 1000, output_tokens: 1 } }));
  assert.equal(rec.tokens.cacheWrite5m, 1000);
  assert.equal(rec.tokens.cacheWrite1h, 0);
});

test('an unknown model keeps its tokens, shows n/a and stays out of the total', () => {
  const entries = [entry(line({ id: 'a' })), entry(line({ id: 'b', model: 'claude-mystery-9' }))];
  const r = aggregate(entries, { branch: 'feat/x' });
  assert.equal(r.tokens.input, 2000);
  assert.deepEqual(r.unknown_models, ['claude-mystery-9']);
  assert.equal(r.models.find((m) => m.model === 'claude-mystery-9').cost_usd, null);
  const md = render(r);
  assert.match(md, /claude-mystery-9 \| 1 \| 1,000 \| 0 \| 0 \| 100 \| n\/a/);
  assert.match(md, /no known price for `claude-mystery-9`/);
  near(r.cost_usd, costOf('claude-opus-5-5', { input: 1000, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 100 }));
});

test('totals add up across models and agents', () => {
  const one = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 };
  const entries = [
    entry(line({ id: 'a', model: 'claude-opus-5-5', usage: one }), 'reviewer'),
    entry(line({ id: 'b', model: 'claude-sonnet-5-5-20260101', usage: one }), 'reviewer'),
    entry(line({ id: 'c', model: 'claude-haiku-5-5', usage: one })),
  ];
  const r = aggregate(entries, { branch: 'feat/x' });
  near(r.cost_usd, 4 + 20 + 0.2 + (2 + 10 + 0.1) + (0.1 + 0.5 + 0.01));
  near(r.agents.find((a) => a.agent === 'reviewer').cost_usd, 24.2 + 12.1);
  near(r.agents.reduce((s, a) => s + a.cost_usd, 0), r.cost_usd);
  assert.equal(r.tokens.input, 3_000_000);
});

test('agents beyond the top 15 are summed into one row', () => {
  const entries = Array.from({ length: 17 }, (_, i) => entry(line({ id: `m${i}` }), `agent-${i}`));
  const md = render(aggregate(entries, { branch: 'feat/x' }));
  assert.match(md, /\| 2 other agents \| 2 \|/);
});

test('the Markdown carries the section title and the subscription note', () => {
  const md = render(aggregate([entry(line())], { branch: 'feat/x' }));
  assert.match(md, /^## Cost of this PR/);
  assert.ok(md.includes(SUBSCRIPTION_NOTE));
  assert.match(SUBSCRIPTION_NOTE, /no per-PR bill/);
  assert.match(SUBSCRIPTION_NOTE, /weekly limit is the real budget/);
});

test('no transcript text, tool input or path reaches the output', () => {
  const o = JSON.parse(line({ text: 'SECRET_TEXT' }));
  o.message.content.push({ type: 'tool_use', input: { file_path: '/SECRET_TEXT/x', command: 'SECRET_TEXT' } });
  o.cwd = '/SECRET_TEXT';
  const e = { agent: MAIN_SESSION, record: parseLine(JSON.stringify(o)) };
  const r = aggregate([e], { branch: 'feat/x' });
  assert.ok(!render(r).includes('SECRET_TEXT'));
  assert.ok(!JSON.stringify(r).includes('SECRET_TEXT'));
});

test('CLI names agents from meta files and reads only the requested branch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-cost-'));
  try {
    writeFileSync(join(dir, 's1.jsonl'), [line({ id: 'a' }), line({ id: 'a' }), line({ id: 'z', branch: 'feat/other' })].join('\n') + '\n');
    mkdirSync(join(dir, 's1', 'subagents'), { recursive: true });
    writeFileSync(join(dir, 's1', 'subagents', 'agent-1.jsonl'), `${line({ id: 'b', text: 'SECRET_TEXT' })}\n`);
    writeFileSync(join(dir, 's1', 'subagents', 'agent-1.meta.json'), JSON.stringify({ name: 'back-reviewer', description: 'ignored' }));
    writeFileSync(join(dir, 's1', 'subagents', 'agent-2.jsonl'), `${line({ id: 'c' })}\n`);
    writeFileSync(join(dir, 's1', 'subagents', 'agent-2.meta.json'), JSON.stringify({ description: 'From description' }));
    const run = spawnSync('node', [CLI, '--branch', 'feat/x', '--projects-dir', dir, '--json'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const r = JSON.parse(run.stdout);
    assert.equal(r.messages, 3);
    assert.deepEqual(r.agents.map((a) => a.agent).sort(), ['From description', MAIN_SESSION, 'back-reviewer'].sort());
    assert.ok(!run.stdout.includes('SECRET_TEXT'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
