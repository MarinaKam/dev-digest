// Run: node --test ".claude/skills/pr-self-review/scripts/*.test.mjs"
// Pure-logic tests for the cost report, plus CLI runs against a fake DevDigest API on a
// random loopback port (never the running app).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkApiUrl, NOT_INCLUDED_NOTE, render, repoFromRemote, summarise } from './pr-cost-lib.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'pr-cost.mjs');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

const runRow = (over = {}) => ({
  run_id: 'r1',
  agent_name: 'General Reviewer',
  model: 'deepseek/deepseek-v4-flash',
  status: 'done',
  tokens_in: 60_000,
  tokens_out: 200,
  cost_usd: 0.005,
  ran_at: '2026-12-01T10:00:00Z',
  ...over,
});

test('the total sums completed runs with a known cost, like the PR list badge', () => {
  const r = summarise([
    runRow({ cost_usd: 0.005 }),
    runRow({ cost_usd: 0.0075, agent_name: 'Security Reviewer' }),
    runRow({ status: 'failed', cost_usd: 0.9 }),
    runRow({ status: 'done', cost_usd: null }),
  ]);
  near(r.cost_usd, 0.0125);
  assert.equal(r.runs_total, 4);
  assert.equal(r.runs_counted, 2);
  assert.equal(r.runs_not_done, 1);
  assert.equal(r.runs_done_without_cost, 1);
  assert.equal(r.tokens_in, 120_000);
});

test('no completed run with a cost gives n/a, not $0', () => {
  const r = summarise([runRow({ status: 'running', cost_usd: null })]);
  assert.equal(r.cost_usd, null);
  assert.match(render(r), /\*\*DevDigest review cost:\*\* n\/a/);
});

test('a free model run costs $0 and is counted', () => {
  const r = summarise([runRow({ cost_usd: 0 })]);
  assert.equal(r.cost_usd, 0);
  assert.equal(r.runs_counted, 1);
});

test('malformed rows and fields are dropped or zeroed, never crash', () => {
  const r = summarise([null, 'x', [], runRow({ tokens_in: -5, tokens_out: 'a', cost_usd: Number.NaN, ran_at: 'nope' })]);
  assert.equal(r.runs_total, 1);
  assert.equal(r.runs[0].tokens_in, 0);
  assert.equal(r.runs[0].cost_usd, null);
  assert.equal(r.runs[0].ran_at, null);
  assert.equal(summarise({ not: 'a list' }).runs_total, 0);
});

test('the Markdown shows four decimals, the runs table and what is left out', () => {
  const md = render(summarise([runRow(), runRow({ status: 'failed', cost_usd: null })], { repo: 'o/r', pr: 7 }));
  assert.match(md, /^## Cost of this PR/);
  assert.match(md, /\$0\.0050 · 1 completed runs · 60,000 input \/ 200 output tokens/);
  assert.match(md, /\| `General Reviewer` \| `deepseek\/deepseek-v4-flash` \| `done` \| 60,000 \| 200 \| \$0\.0050 \|/);
  assert.match(md, /Not in the total: 1 runs did not complete\./);
  assert.ok(md.includes(NOT_INCLUDED_NOTE));
});

test('a per-model table appears only when runs used more than one model', () => {
  assert.doesNotMatch(render(summarise([runRow()])), /\| Model \| Runs \|/);
  const md = render(summarise([runRow(), runRow({ model: 'anthropic/claude-haiku-5-5', cost_usd: 0.001 })]));
  assert.match(md, /\| Model \| Runs \|/);
});

test('agent names cannot inject mentions, links, HTML or table breaks', () => {
  const md = render(summarise([runRow({ agent_name: '@team [x](http://e) <img> a|b\nc' })]));
  assert.ok(!/[@<>[\]()]/.test(md.split('\n').find((l) => l.includes('team'))));
  assert.ok(!md.includes('a|b'));
});

test('a bare URL or an entity in an agent name stays inert inside a code span', () => {
  const md = render(summarise([runRow({ agent_name: 'Re-auth https://evil.example/login &#64;team' })]));
  const row = md.split('\n').find((l) => l.includes('evil'));
  assert.match(row, /^\| `Re-auth https:\/\/evil\.example\/login +64;team` \|/);
  assert.ok(!row.includes('&'));
});

test('CLI does not follow a redirect off the API host', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(302, { location: 'http://example.com/repos' });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await cli(['--api', `http://127.0.0.1:${server.address().port}`, '--repo', 'o/r', '--pr', '5']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /cannot reach DevDigest/);
  } finally {
    server.close();
  }
});

test('a PR with no runs says so', () => {
  const md = render(summarise([], { repo: 'o/r', pr: 3 }));
  assert.match(md, /DevDigest has no review runs for o\/r#3\./);
});

test('repoFromRemote reads https and ssh remotes', () => {
  assert.equal(repoFromRemote('https://github.com/MarinaKam/dev-digest.git'), 'MarinaKam/dev-digest');
  assert.equal(repoFromRemote('git@github.com:o/r.git\n'), 'o/r');
  assert.equal(repoFromRemote('https://gitlab.com/o/r.git'), null);
});

test('checkApiUrl accepts only loopback http(s)', () => {
  assert.equal(checkApiUrl('http://localhost:3001/x'), 'http://localhost:3001');
  assert.equal(checkApiUrl('http://127.0.0.1:9'), 'http://127.0.0.1:9');
  assert.equal(checkApiUrl('http://[::1]:9'), 'http://[::1]:9');
  assert.equal(checkApiUrl('http://localhost.evil.com'), null);
  assert.equal(checkApiUrl('file:///etc/passwd'), null);
  assert.equal(checkApiUrl('not a url'), null);
});

function fakeApi(routes) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const body = routes[req.url];
    res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body ?? { error: 'not found' }));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })));
}

function cli(args) {
  return new Promise((resolve) => {
    const child = spawn('node', [CLI, ...args], { env: { ...process.env, DEVDIGEST_API: '' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('CLI finds the repo and PR by name and number and prints the runs, GET only', async () => {
  const { server, seen, port } = await fakeApi({
    '/repos': [{ id: 'repo-1', full_name: 'Owner/Repo' }, { id: 'repo-2', full_name: 'other/x' }],
    '/repos/repo-1/pulls': [{ id: 'pr-uuid', number: 12 }, { id: 'pr-other', number: 13 }],
    '/pulls/pr-uuid/runs': [runRow(), runRow({ agent_name: 'Security Reviewer', cost_usd: 0.002 })],
  });
  try {
    const r = await cli(['--api', `http://127.0.0.1:${port}`, '--repo', 'owner/repo', '--pr', '12', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.stdout);
    near(report.cost_usd, 0.007);
    assert.equal(report.pr, 12);
    assert.ok(seen.every((s) => s.startsWith('GET ')));
  } finally {
    server.close();
  }
});

test('CLI fails clearly when the PR is not in DevDigest or the API is not loopback', async () => {
  const { server, port } = await fakeApi({ '/repos': [{ id: 'repo-1', full_name: 'o/r' }], '/repos/repo-1/pulls': [] });
  try {
    const missing = await cli(['--api', `http://127.0.0.1:${port}`, '--repo', 'o/r', '--pr', '5']);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /o\/r#5 is not in DevDigest/);
  } finally {
    server.close();
  }
  const remote = await cli(['--api', 'https://example.com', '--repo', 'o/r', '--pr', '5']);
  assert.equal(remote.status, 2);
  assert.match(remote.stderr, /must be an http\(s\) URL on localhost/);
  const badPr = await cli(['--api', 'http://127.0.0.1:1', '--repo', 'o/r', '--pr', '5; rm -rf /']);
  assert.equal(badPr.status, 2);
});
