// Pure logic for the "Cost of this PR" report: parse a transcript line, dedupe, aggregate,
// price and render. No file system access here, so every function can be tested with plain
// objects. The CLI (pr-cost.mjs) does the walking and reading.
//
// Privacy rule: a transcript line holds the conversation text, tool input and file paths.
// parseLine copies out only the numbers, the model id, the branch and the timestamp, so
// nothing else can reach the output, whatever a later change renders.

// USD per million tokens, https://platform.claude.com/docs/en/about-claude/pricing,
// read 2026-11-30. Cache reads are 0.05x the base input price on Opus 5.5 and Sonnet 5.5
// (pricing page, footnote 2), so 0.2 and 0.1 here; Haiku 5.5's cache read is $0.01 per MTok.
// Haiku is the price for prompts up to 100k tokens; a longer prompt is
// billed higher, so the Haiku figure can only be too low, never too high.
export const PRICES = [
  { match: /^claude-opus-5-5/, name: 'Opus 5.5', input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  { match: /^claude-sonnet-5-5/, name: 'Sonnet 5.5', input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  { match: /^claude-haiku-5-5/, name: 'Haiku 5.5', input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5 },
];

export const MAIN_SESSION = 'main session';

export const SUBSCRIPTION_NOTE =
  'On a subscription there is no per-PR bill. The dollar figure is what the same tokens would cost at API prices, ' +
  "so it measures effort, not money owed. The plan's weekly limit is the real budget.";

const KINDS = ['input', 'cacheWrite5m', 'cacheWrite1h', 'cacheRead', 'output'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function emptyTokens() {
  return { input: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 };
}

// A timestamp counts only when it parses; it is stored as a canonical ISO string.
function normaliseTimestamp(ts) {
  if (typeof ts !== 'string') return '';
  const ms = Date.parse(ts);
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString();
}

/** One JSONL line -> a small record, or null when it is not a billable assistant message. */
export function parseLine(line) {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch {
    return null;
  }
  if (!obj || obj.type !== 'assistant' || !obj.message || typeof obj.message !== 'object') return null;
  const usage = obj.message.usage;
  if (!usage || typeof usage !== 'object') return null;

  const split = usage.cache_creation && typeof usage.cache_creation === 'object' ? usage.cache_creation : null;
  // When the flat total is 0 or absent but the 5m/1h split exists, the split sum is the total.
  const splitSum = split ? num(split.ephemeral_5m_input_tokens) + num(split.ephemeral_1h_input_tokens) : 0;
  const total = num(usage.cache_creation_input_tokens) || splitSum;
  const write1h = split ? Math.min(num(split.ephemeral_1h_input_tokens), total) : 0;
  // Anything the split does not name is priced as the cheaper 5-minute write.
  const write5m = total - write1h;

  const tokens = {
    input: num(usage.input_tokens),
    cacheWrite5m: write5m,
    cacheWrite1h: write1h,
    cacheRead: num(usage.cache_read_input_tokens),
    output: num(usage.output_tokens),
  };
  if (KINDS.every((k) => tokens[k] === 0)) return null;

  const id =
    typeof obj.message.id === 'string' && obj.message.id
      ? `m:${obj.message.id}`
      : typeof obj.requestId === 'string' && obj.requestId
        ? `r:${obj.requestId}`
        : null;
  return {
    id,
    branch: typeof obj.gitBranch === 'string' ? obj.gitBranch : '',
    timestamp: normaliseTimestamp(obj.timestamp),
    model: typeof obj.message.model === 'string' ? obj.message.model : 'unknown',
    tokens,
  };
}

/**
 * Sum records into per-model, per-agent and total buckets.
 * `entries` is [{ agent, record }]. A message written twice while streaming shares one id:
 * the copy with the most output tokens is the final one, so that one is kept. A record with
 * no id cannot be matched, so it is counted as it is.
 */
export function aggregate(entries, { branch, since, unreadable = 0 } = {}) {
  const sinceMs = since ? Date.parse(since) : null;
  const kept = new Map();
  const anonymous = [];
  for (const { agent, record } of entries) {
    if (!record) continue;
    if (branch && record.branch !== branch) continue;
    if (sinceMs !== null && !(Date.parse(record.timestamp) >= sinceMs)) continue;
    if (!record.id) {
      anonymous.push({ agent, record });
      continue;
    }
    const prev = kept.get(record.id);
    if (!prev || record.tokens.output > prev.record.tokens.output) kept.set(record.id, { agent, record });
  }

  const byModel = new Map();
  const byAgent = new Map();
  const total = emptyTokens();
  let messages = 0;
  let first = null;
  let last = null;
  const add = (bucket, rec) => {
    for (const k of KINDS) bucket.tokens[k] += rec.tokens[k];
    bucket.messages += 1;
  };
  for (const { agent, record } of [...kept.values(), ...anonymous]) {
    messages += 1;
    for (const k of KINDS) total[k] += record.tokens[k];
    if (record.timestamp) {
      if (first === null || record.timestamp < first) first = record.timestamp;
      if (last === null || record.timestamp > last) last = record.timestamp;
    }
    if (!byModel.has(record.model)) byModel.set(record.model, { model: record.model, tokens: emptyTokens(), messages: 0 });
    add(byModel.get(record.model), record);
    // An agent can mix models, so its cost is priced per model first and then summed.
    if (!byAgent.has(agent)) byAgent.set(agent, { agent, tokens: emptyTokens(), messages: 0, perModel: new Map() });
    const a = byAgent.get(agent);
    add(a, record);
    if (!a.perModel.has(record.model)) a.perModel.set(record.model, emptyTokens());
    for (const k of KINDS) a.perModel.get(record.model)[k] += record.tokens[k];
  }

  const models = [...byModel.values()].map((m) => ({ ...m, cost: costOf(m.model, m.tokens) }));
  const agents = [...byAgent.values()].map((a) => {
    let cost = 0;
    let unpriced = false;
    for (const [model, t] of a.perModel) {
      const c = costOf(model, t);
      if (c === null) unpriced = true;
      else cost += c;
    }
    return { agent: a.agent, tokens: a.tokens, messages: a.messages, cost, unpriced };
  });
  models.sort((x, y) => (y.cost ?? -1) - (x.cost ?? -1));
  agents.sort((x, y) => y.cost - x.cost);

  const unknownModels = models.filter((m) => m.cost === null).map((m) => m.model);
  const totalCost = models.reduce((s, m) => s + (m.cost ?? 0), 0);
  return {
    branch: branch ?? null,
    since: since ?? null,
    unreadable,
    period: { first, last },
    messages,
    tokens: total,
    cost_usd: messages === 0 ? 0 : totalCost,
    cost_is_partial: unknownModels.length > 0,
    unknown_models: unknownModels,
    models: models.map((m) => ({ model: m.model, messages: m.messages, tokens: m.tokens, cost_usd: m.cost })),
    agents: agents.map((a) => ({ agent: a.agent, messages: a.messages, tokens: a.tokens, cost_usd: a.cost, partial: a.unpriced })),
  };
}

/** Price one model's tokens in USD, or null when the model has no known price. */
export function costOf(model, t) {
  const p = PRICES.find((x) => x.match.test(model));
  if (!p) return null;
  return (t.input * p.input + t.cacheWrite5m * p.write5m + t.cacheWrite1h * p.write1h + t.cacheRead * p.read + t.output * p.output) / 1e6;
}

const fmtInt = (n) => n.toLocaleString('en-US');
const fmtUsd = (n) => (n === null ? 'n/a' : `$${n.toFixed(2)}`);
const sumTokens = (t) => KINDS.reduce((s, k) => s + t[k], 0);
// Agent names come from subagent meta files, which are not trusted: keep the cell on one
// line and drop every character that could render as a mention, link, HTML or reference.
const cell = (s) => String(s).replace(/[\r\n|`@<>[\]()#]/g, ' ').slice(0, 80);
const unreadableNote = (report) =>
  report.unreadable > 0 ? [`Note: ${fmtInt(report.unreadable)} transcript files could not be read.`, ''] : [];

export function render(report, { top = 15 } = {}) {
  const out = ['## Cost of this PR', ''];
  if (report.messages === 0) {
    out.push(`No transcript messages found for branch \`${cell(report.branch ?? 'any')}\`${report.since ? ` since ${report.since}` : ''}.`, '');
    out.push(...unreadableNote(report), SUBSCRIPTION_NOTE);
    return out.join('\n') + '\n';
  }
  const t = report.tokens;
  const approx = report.cost_is_partial ? ' (partial: some models have no known price)' : '';
  out.push(
    `**Total:** ${fmtUsd(report.cost_usd)} API-price equivalent${approx} · ${fmtInt(sumTokens(t))} tokens ` +
      `(input ${fmtInt(t.input)}, cache write 5m ${fmtInt(t.cacheWrite5m)}, cache write 1h ${fmtInt(t.cacheWrite1h)}, ` +
      `cache read ${fmtInt(t.cacheRead)}, output ${fmtInt(t.output)}) · ${fmtInt(report.messages)} messages`,
    '',
    `**Period:** ${report.period.first} to ${report.period.last} · branch \`${cell(report.branch ?? 'any')}\``,
    '',
    '### By model',
    '',
    '| Model | Messages | Input | Cache write | Cache read | Output | Cost |',
    '|---|---:|---:|---:|---:|---:|---:|',
  );
  for (const m of report.models) {
    out.push(
      `| ${cell(m.model)} | ${fmtInt(m.messages)} | ${fmtInt(m.tokens.input)} | ${fmtInt(m.tokens.cacheWrite5m + m.tokens.cacheWrite1h)} | ${fmtInt(m.tokens.cacheRead)} | ${fmtInt(m.tokens.output)} | ${fmtUsd(m.cost_usd)} |`,
    );
  }
  out.push('', `### By agent (top ${top} by cost)`, '', '| Agent | Messages | Tokens | Cost |', '|---|---:|---:|---:|');
  const shown = report.agents.slice(0, top);
  const rest = report.agents.slice(top);
  for (const a of shown) {
    out.push(`| ${cell(a.agent)} | ${fmtInt(a.messages)} | ${fmtInt(sumTokens(a.tokens))} | ${fmtUsd(a.cost_usd)}${a.partial ? ' (partial)' : ''} |`);
  }
  if (rest.length > 0) {
    const tok = rest.reduce((s, a) => s + sumTokens(a.tokens), 0);
    const msg = rest.reduce((s, a) => s + a.messages, 0);
    const cost = rest.reduce((s, a) => s + a.cost_usd, 0);
    out.push(`| ${fmtInt(rest.length)} other agents | ${fmtInt(msg)} | ${fmtInt(tok)} | ${fmtUsd(cost)} |`);
  }
  out.push('');
  if (report.unknown_models.length > 0) {
    out.push(`Note: no known price for ${report.unknown_models.map((m) => `\`${cell(m)}\``).join(', ')}; their tokens are counted, their cost is shown as n/a and left out of the total.`, '');
  }
  out.push(...unreadableNote(report));
  out.push('Note: Haiku is priced for prompts up to 100k tokens.', '', SUBSCRIPTION_NOTE);
  return out.join('\n') + '\n';
}
