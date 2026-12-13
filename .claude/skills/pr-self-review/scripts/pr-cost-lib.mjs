// Pure logic for the "Cost of this PR" report: what DevDigest itself spent reviewing one
// pull request. Input is the run list of GET /pulls/:id/runs; output is a summary and a
// Markdown section. No network or file access here, so every function is testable with
// plain objects. The CLI (pr-cost.mjs) does the lookups.
//
// The total follows the rule of the PR list's cost badge (server/src/modules/pulls/
// repository.ts, costByPr): the sum of cost_usd over runs with status 'done' and a known
// cost. Other runs are listed and counted, never added.

export const NOT_INCLUDED_NOTE =
  'Sum of cost_usd over completed runs, the same rule as the cost on the pull request list. ' +
  'The Intent Layer classifier call is written to the run log only, not stored, so it is not included.';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v) => (typeof v === 'string' ? v : '');

/** One API run -> the fields the report uses, or null when it is not a run object. */
export function normaliseRun(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ranAt = Date.parse(str(raw.ran_at));
  return {
    agent: str(raw.agent_name) || 'unknown agent',
    model: str(raw.model) || 'unknown model',
    status: str(raw.status) || 'unknown',
    tokensIn: num(raw.tokens_in) ?? 0,
    tokensOut: num(raw.tokens_out) ?? 0,
    costUsd: num(raw.cost_usd),
    ranAt: Number.isNaN(ranAt) ? '' : new Date(ranAt).toISOString(),
  };
}

/** Summarise the run list of one pull request. */
export function summarise(rawRuns, { repo = null, pr = null } = {}) {
  const runs = (Array.isArray(rawRuns) ? rawRuns : []).map(normaliseRun).filter(Boolean);
  runs.sort((a, b) => a.ranAt.localeCompare(b.ranAt));
  const counted = runs.filter((r) => r.status === 'done' && r.costUsd !== null);
  const byModel = new Map();
  for (const r of counted) {
    const m = byModel.get(r.model) ?? { model: r.model, runs: 0, tokens_in: 0, tokens_out: 0, cost_usd: 0 };
    m.runs += 1;
    m.tokens_in += r.tokensIn;
    m.tokens_out += r.tokensOut;
    m.cost_usd += r.costUsd;
    byModel.set(r.model, m);
  }
  return {
    repo,
    pr,
    runs_total: runs.length,
    runs_counted: counted.length,
    runs_done_without_cost: runs.filter((r) => r.status === 'done' && r.costUsd === null).length,
    runs_not_done: runs.filter((r) => r.status !== 'done').length,
    tokens_in: counted.reduce((s, r) => s + r.tokensIn, 0),
    tokens_out: counted.reduce((s, r) => s + r.tokensOut, 0),
    cost_usd: counted.length === 0 ? null : counted.reduce((s, r) => s + r.costUsd, 0),
    models: [...byModel.values()].sort((a, b) => b.cost_usd - a.cost_usd),
    runs: runs.map((r) => ({
      agent: r.agent,
      model: r.model,
      status: r.status,
      tokens_in: r.tokensIn,
      tokens_out: r.tokensOut,
      cost_usd: r.costUsd,
      ran_at: r.ranAt || null,
    })),
  };
}

const fmtInt = (n) => n.toLocaleString('en-US');
// Review runs cost fractions of a cent, so four decimals.
const fmtUsd = (n) => (n === null ? 'n/a' : `$${n.toFixed(4)}`);
// Agent names and models come from the API, which stores what users typed: keep a cell on
// one line and drop every character that could render as a mention, link, HTML or reference.
const cell = (s) => String(s).replace(/[\r\n|`@<>[\]()#&]/g, ' ').slice(0, 80);
// A code span on top: GitHub neither autolinks a bare URL nor decodes an entity inside one.
const code = (s) => `\`${cell(s)}\``;

export function render(report) {
  const out = ['## Cost of this PR', ''];
  const target = report.repo && report.pr !== null ? `${cell(report.repo)}#${report.pr}` : 'this pull request';
  if (report.runs_total === 0) {
    out.push(`DevDigest has no review runs for ${target}.`, '', NOT_INCLUDED_NOTE);
    return `${out.join('\n')}\n`;
  }
  out.push(
    `**DevDigest review cost:** ${fmtUsd(report.cost_usd)} · ${fmtInt(report.runs_counted)} completed runs · ` +
      `${fmtInt(report.tokens_in)} input / ${fmtInt(report.tokens_out)} output tokens`,
    '',
  );
  if (report.models.length > 1) {
    out.push('| Model | Runs | Input | Output | Cost |', '|---|---:|---:|---:|---:|');
    for (const m of report.models) {
      out.push(`| ${code(m.model)} | ${fmtInt(m.runs)} | ${fmtInt(m.tokens_in)} | ${fmtInt(m.tokens_out)} | ${fmtUsd(m.cost_usd)} |`);
    }
    out.push('');
  }
  out.push('| Agent | Model | Status | Input | Output | Cost |', '|---|---|---|---:|---:|---:|');
  for (const r of report.runs) {
    out.push(
      `| ${code(r.agent)} | ${code(r.model)} | ${code(r.status)} | ${fmtInt(r.tokens_in)} | ${fmtInt(r.tokens_out)} | ${fmtUsd(r.cost_usd)} |`,
    );
  }
  out.push('');
  const skipped = [];
  if (report.runs_not_done > 0) skipped.push(`${fmtInt(report.runs_not_done)} runs did not complete`);
  if (report.runs_done_without_cost > 0) skipped.push(`${fmtInt(report.runs_done_without_cost)} completed runs have no cost from the provider`);
  if (skipped.length > 0) out.push(`Not in the total: ${skipped.join('; ')}.`, '');
  out.push(NOT_INCLUDED_NOTE);
  return `${out.join('\n')}\n`;
}

/** "owner/name" from a git remote URL (https or ssh), or null. */
export function repoFromRemote(url) {
  const m = /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(str(url).trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The API base URL, accepted only on a loopback host: the report reads the local app. */
export function checkApiUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null;
  return u.origin;
}
