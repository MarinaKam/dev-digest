// Run: node --test ".claude/skills/workflow-retro/scripts/*.test.mjs"
// Pure-logic tests on the synthetic journals in fixtures/project (session "sess-1": a main
// session that launches implementer a1 and test-writer a2), plus CLI runs against that folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  analyseJournal,
  analyseSession,
  cell,
  LEDGER_HEADER,
  ledgerLine,
  ledgerPathInside,
  parseJsonl,
  parsePrices,
  projectFolderName,
  render,
  shortPath,
} from './retro-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, 'retro.mjs');
const PROJECT = join(HERE, 'fixtures', 'project');
const load = (rel) => parseJsonl(readFileSync(join(PROJECT, rel), 'utf8')).entries;
const meta = (id) => JSON.parse(readFileSync(join(PROJECT, 'sess-1', 'subagents', `agent-${id}.meta.json`), 'utf8'));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

const PRICES = {
  'claude-opus-5-5': { input: 5, output: 25, cache_write: 6.25, cache_read: 0.5 },
  'claude-sonnet-5': { input: 3, output: 15, cache_write: 3.75, cache_read: 0.3 },
};

const session = () => ({
  sessionId: 'sess-1',
  main: load('sess-1.jsonl'),
  agents: ['a1', 'a2'].map((id) => ({ agentId: id, meta: meta(id), entries: load(`sess-1/subagents/agent-${id}.jsonl`) })),
});
const byId = (report, id) => report.agents.find((a) => a.id === id);

test('a malformed line is skipped and counted', () => {
  const { entries, bad } = parseJsonl(readFileSync(join(PROJECT, 'sess-1/subagents/agent-a1.jsonl'), 'utf8'));
  assert.equal(bad, 1);
  assert.equal(entries.length, 14);
});

test('usage repeated on every line of one response is counted once (dedupe by message.id)', () => {
  const s = analyseJournal(load('sess-1/subagents/agent-a1.jsonl'));
  assert.equal(s.responses, 5);
  assert.deepEqual(
    { input: s.tokens.input, cache_creation: s.tokens.cache_creation, cache_read: s.tokens.cache_read, output: s.tokens.output },
    { input: 140, cache_creation: 1000, cache_read: 4600, output: 150 },
  );
});

test('usage without message.id falls back to requestId', () => {
  const line = (uuid) => ({
    type: 'assistant',
    uuid,
    requestId: 'req_x',
    timestamp: '2026-12-01T10:00:00Z',
    message: { model: 'm', usage: { input_tokens: 7, output_tokens: 3 }, content: [] },
  });
  const s = analyseJournal([line('a'), line('b')]);
  assert.equal(s.tokens.input, 7);
  assert.equal(s.tokens.output, 3);
});

test('usage without message.id, requestId or uuid is counted per line, not merged', () => {
  const line = (input) => ({
    type: 'assistant',
    timestamp: '2026-12-01T10:00:00Z',
    message: { model: 'm', usage: { input_tokens: input, output_tokens: 1 }, content: [] },
  });
  const s = analyseJournal([line(7), line(5)]);
  assert.equal(s.responses, 2);
  assert.equal(s.tokens.input, 12);
  assert.equal(s.tokens.output, 2);
});

test('a model or a price key named __proto__ is data: no prototype pollution, correct totals', () => {
  const entry = (id, model) => ({
    type: 'assistant',
    timestamp: '2026-12-01T10:00:00Z',
    message: { id, model, usage: { input_tokens: 1_000_000, output_tokens: 0 }, content: [{ type: 'tool_use', id: `t-${id}`, name: '__proto__', input: {} }] },
  });
  const prices = parsePrices('{"__proto__":{"input":2,"output":0,"cache_write":0,"cache_read":0},"m":{"input":1,"output":0,"cache_write":0,"cache_read":0}}');
  assert.equal(Object.getPrototypeOf(prices), null);
  assert.deepEqual(Object.keys(prices).sort(), ['__proto__', 'm']);
  const r = analyseSession({ main: [entry('r1', '__proto__'), entry('r2', 'm')] }, { prices });
  assert.equal(({}).input, undefined, 'Object.prototype is not polluted');
  assert.equal(Object.hasOwn(Object.prototype, 'input'), false);
  assert.equal(r.totals.tokens.input, 2_000_000);
  near(r.totals.cost_usd, 3);
  assert.deepEqual(r.totals.unpriced_models, []);
  assert.deepEqual(Object.entries(r.totals.tools), [['__proto__', 2]]);
  assert.equal(r.totals.tool_calls, 2);
});

test('per-agent and total tokens, cache efficiency', () => {
  const r = analyseSession(session());
  assert.equal(byId(r, 'main').tokens.total, 1679);
  assert.equal(byId(r, 'a1').tokens.total, 5890);
  assert.equal(byId(r, 'a2').tokens.total, 2105);
  assert.equal(r.totals.tokens.total, 9674);
  near(r.totals.cache_ratio, 7600 / (224 + 1600 + 7600));
  near(byId(r, 'a1').cache_ratio, 4600 / (140 + 1000 + 4600));
  assert.equal(r.agents_count, 2);
});

test('active time leaves out the idle stretch between a handback and the resume', () => {
  const r = analyseSession(session());
  assert.equal(byId(r, 'a1').span_ms, 359_000);
  assert.equal(byId(r, 'a1').active_ms, 179_000);
  assert.equal(byId(r, 'a2').active_ms, 240_000);
});

test('parallelism, workflow window, wall-clock and critical path', () => {
  const r = analyseSession(session());
  assert.equal(r.workflow_window_ms, 359_000);
  near(r.parallelism, (179_000 + 240_000) / 359_000);
  assert.equal(r.session_wall_ms, 600_000);
  assert.equal(r.critical_path.id, 'a2');
});

test('launch order follows the Agent tool calls of the parent', () => {
  const r = analyseSession(session());
  assert.deepEqual(
    r.agents.map((a) => a.id),
    ['main', 'a1', 'a2'],
  );
  assert.equal(byId(r, 'a1').launched_at, Date.parse('2026-12-01T10:00:01Z'));
  assert.equal(byId(r, 'a1').type, 'implementer');
});

test('resumes count messages sent to the agent id or to its launch name', () => {
  const r = analyseSession(session());
  assert.equal(byId(r, 'a1').resumes, 2);
  assert.equal(byId(r, 'a2').resumes, 0);
  assert.equal(byId(r, 'a1').handbacks, 2);
  assert.equal(r.totals.resumes, 2);
});

test('duplicated reads count every read of a path, per agent', () => {
  const r = analyseSession(session());
  const by = Object.assign(Object.create(null), { main: 1, a1: 2, a2: 1 });
  assert.deepEqual(r.duplicated_reads, [{ path: '/repo/src/x.ts', reads: 4, by }]);
});

test('failures fall into the taxonomy', () => {
  const r = analyseSession(session());
  assert.deepEqual(byId(r, 'main').errors, { api_error: 1, tool_denied: 0, tool_error: 0, blocked_on_human: 0 });
  assert.deepEqual(byId(r, 'a1').errors, { api_error: 0, tool_denied: 1, tool_error: 1, blocked_on_human: 0 });
  assert.deepEqual(byId(r, 'a2').errors, { api_error: 0, tool_denied: 0, tool_error: 0, blocked_on_human: 2 });
  assert.deepEqual(r.totals.errors, { api_error: 1, tool_denied: 1, tool_error: 1, blocked_on_human: 2 });
});

test('tool calls per tool, and written paths per agent', () => {
  const r = analyseSession(session());
  assert.equal(r.totals.tool_calls, 15);
  assert.equal(r.totals.tools.Read, 4);
  assert.deepEqual(byId(r, 'a1').writes, ['/repo/src/x.ts']);
});

test('without prices every cost is n/a; with prices it is tokens times price', () => {
  const none = analyseSession(session());
  assert.equal(none.totals.cost_usd, null);
  assert.match(render(none), /- Cost: n\/a \(no --prices given\)/);

  const r = analyseSession(session(), { prices: parsePrices(JSON.stringify(PRICES)), useful: 2, usefulLabel: 'spec' });
  near(r.totals.cost_usd, 0.01597 + 0.00312);
  near(byId(r, 'a2').cost_usd, 0.00312);
  near(r.useful.usd_each, (0.01597 + 0.00312) / 2);
});

test('a model without a price makes its cost n/a and is named', () => {
  const r = analyseSession(session(), { prices: parsePrices({ 'claude-opus-5': PRICES['claude-opus-5-5'] }) });
  assert.equal(r.totals.cost_usd, null);
  assert.deepEqual(r.totals.unpriced_models, ['claude-sonnet-5']);
  assert.notEqual(byId(r, 'a1').cost_usd, null, 'a price key that prefixes the model id applies');
});

test('bad prices are refused', () => {
  assert.throws(() => parsePrices('{'), /not valid JSON/);
  assert.throws(() => parsePrices({ m: { input: 1 } }), /needs numeric/);
});

test('the report never carries prompts, messages, commands or file contents', () => {
  const r = analyseSession(session(), { prices: parsePrices(PRICES) });
  const text = render(r) + JSON.stringify(r);
  assert.doesNotMatch(text, /SECRET/);
  assert.match(render(r, { root: '/repo' }), /\| src\/x\.ts \| 4 \| main 1, a1 2, a2 1 \|/);
});

test('paths are shown relative to the repository or the home folder, and never cut short', () => {
  const long = `/home/u/${'d/'.repeat(80)}f.md`;
  assert.equal(shortPath('/repo/a.ts', '/repo', '/home/u'), 'a.ts');
  assert.equal(shortPath('/home/u/.claude/x.md', '/repo', '/home/u'), '~/.claude/x.md');
  assert.ok(shortPath(long, '/repo', '/home/u').endsWith('f.md'));
});

test('ledger line and header', () => {
  const r = analyseSession(session());
  const line = ledgerLine(r, { date: '2026-12-01', label: 'run-plan a|b', recommendation: 'merge a1+a2\nnow' });
  assert.equal(line, '| 2026-12-01 | run-plan a b | 2 | 9,674 | n/a | 80.6% | 2 | 15 | 1.17 | merge a1+a2 now |\n');
  const cells = line.slice(2, -3).split(' | ');
  assert.equal(cells.length, 10);
  assert.equal(cells[7], '15', 'tool calls');
  assert.equal(cells[8], '1.17', 'parallelism');
  assert.match(LEDGER_HEADER, /\| Date \| Workflow \| Agents \| Total tokens \| Cost \| Cache % \| Resumes \| Tool calls \| Parallelism \| Top recommendation \|/);
  assert.match(LEDGER_HEADER, /\n\|---\|---\|---:\|---:\|---:\|---:\|---:\|---:\|---:\|---\|\n/);
});

test('a ledger line without a workflow window prints n/a for parallelism', () => {
  const r = { ...analyseSession(session()), parallelism: null };
  const line = ledgerLine(r, { date: '2026-12-01', label: 'l', recommendation: 'x' });
  assert.equal(line, '| 2026-12-01 | l | 2 | 9,674 | n/a | 80.6% | 2 | 15 | n/a | x |\n');
});

test('a cell cannot carry a Markdown link or image, and the recommendation is cut at 200 characters', () => {
  const evil = '![x](https://evil.example/p.png) [click](https://evil.example)';
  const out = cell(evil);
  assert.equal(out, '\\!\\[x\\]\\(https://evil.example/p.png\\) \\[click\\]\\(https://evil.example\\)');
  assert.doesNotMatch(out, /(^|[^\\])[[\]()!]/, 'every bracket, parenthesis and ! is escaped');
  assert.equal(cell('a\\b'), 'a\\\\b', 'a backslash is escaped too, so it cannot undo an escape');
  assert.equal(cell(`${'x'.repeat(99)}[`, 100), `${'x'.repeat(99)}\\[`, 'cut first, then escape');
  const r = analyseSession(session());
  const line = ledgerLine(r, { date: '2026-12-01', label: 'l', recommendation: 'y'.repeat(300) });
  assert.ok(line.includes(`| ${'y'.repeat(200)} |`));
  assert.ok(!line.includes('y'.repeat(201)));
});

test('the ledger path must be a .md file inside the repository', () => {
  const p = { resolve, relative, isAbsolute };
  assert.equal(ledgerPathInside('/repo', 'docs/retros/ledger.md', p), '/repo/docs/retros/ledger.md');
  assert.equal(ledgerPathInside('/repo', '../other/ledger.md', p), null);
  assert.equal(ledgerPathInside('/repo', '/tmp/ledger.md', p), null);
  assert.equal(ledgerPathInside('/repo', 'docs/retros/ledger.sh', p), null);
  assert.equal(ledgerPathInside('/repo', '.', p), null);
  assert.equal(ledgerPathInside('/repo', 'docs/retros/other.md', p), '/repo/docs/retros/other.md');
  for (const outsideRetros of ['AGENTS.md', 'CLAUDE.md', '.claude/agents/x.md', '.claude/skills/a/SKILL.md', 'server/AGENTS.md', 'docs/x.md', 'docs/retros/sub/x.md', 'retros/x.md', 'docs\\retros\\x.md', 'Docs/Retros/x.md']) {
    assert.equal(ledgerPathInside('/repo', outsideRetros, p), null, outsideRetros);
  }
});

test('project folder name replaces every non-alphanumeric character', () => {
  assert.equal(projectFolderName('/Users/x/dev-digest'), '-Users-x-dev-digest');
  assert.equal(projectFolderName('/a/b/.claude/w'), '-a-b--claude-w');
});

const cli = (args) => spawnSync(process.execPath, [CLI, '--project-dir', PROJECT, ...args], { encoding: 'utf8' });

test('CLI prints the Markdown report for a session', () => {
  const r = cli(['--session', 'sess-1']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^## Workflow retro: metrics for session sess-1/);
  assert.match(r.stdout, /\| a1 \| implementer \| claude-opus-5-5 \| 2m 59s \| 5m 59s \| 6 \|/);
  assert.doesNotMatch(r.stdout, /SECRET/);
});

test('CLI picks the newest session when --session is absent, and emits JSON', () => {
  const r = cli(['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).session_id, 'sess-1');
});

test('CLI refuses a ledger outside the repository and writes nothing', () => {
  const outside = join(tmpdir(), `retro-ledger-${process.pid}.md`);
  const r = cli(['--session', 'sess-1', '--ledger', outside, '--label', 'x']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /must be a \.md file directly in docs\/retros\/ inside the repository/);
  assert.throws(() => readFileSync(outside));
});

test('CLI refuses a ledger without a label, and unknown flags', () => {
  assert.match(cli(['--session', 'sess-1', '--ledger', 'docs/retros/ledger.md']).stderr, /needs --label/);
  assert.match(cli(['--bogus']).stderr, /unknown argument/);
  assert.match(cli(['--session', '../etc']).stderr, /must be a session id/);
});
