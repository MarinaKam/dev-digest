// Pure logic for the workflow retro: Claude Code session journals (JSONL) in, metrics out.
// No file or network access here, so every function is testable with plain objects; the CLI
// (retro.mjs) finds and reads the files.
//
// Journal facts this relies on:
// - One API response is written as several assistant lines (one per content block) that repeat
//   the same message.usage. Usage is deduplicated by message.id (fallback requestId, then uuid).
// - Tool calls are assistant content items {type:"tool_use", id, name, input}; results are user
//   content items {type:"tool_result", tool_use_id, is_error}. A denied call carries a
//   line-level toolDenialKind ("permission-rule", "automode-blocked", "user-rejected", ...).
// - A failed API call is an assistant line with isApiErrorMessage (model "<synthetic>").
//
// The output never holds prompt text, messages or tool inputs, except the file paths of
// Read / Edit / Write calls and the subagent description, type and name (from the Agent tool
// input and the subagent meta file); every one of those goes through cell() when rendered.
// Maps keyed by journal or --prices data have no prototype, so a key like "__proto__" is data.

const PATH_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const HANDBACK_TOOLS = new Set(['SubagentHandback']);
export const ERROR_KINDS = ['api_error', 'tool_denied', 'tool_error', 'blocked_on_human'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const str = (v) => (typeof v === 'string' ? v : '');
const ms = (ts) => {
  const t = Date.parse(str(ts));
  return Number.isNaN(t) ? null : t;
};
const emptyTokens = () => ({ input: 0, cache_creation: 0, cache_creation_1h: 0, cache_read: 0, output: 0 });
export const totalTokens = (t) => t.input + t.cache_creation + t.cache_read + t.output;

/** JSONL text -> parsed objects; malformed lines are counted and skipped. */
export function parseJsonl(text) {
  const entries = [];
  let bad = 0;
  for (const line of str(text).split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o && typeof o === 'object' && !Array.isArray(o)) entries.push(o);
      else bad++;
    } catch {
      bad++;
    }
  }
  return { entries, bad };
}

function usageOf(u) {
  const t = emptyTokens();
  t.input = num(u.input_tokens);
  t.cache_creation = num(u.cache_creation_input_tokens);
  t.cache_creation_1h = Math.min(num(u.cache_creation?.ephemeral_1h_input_tokens), t.cache_creation);
  t.cache_read = num(u.cache_read_input_tokens);
  t.output = num(u.output_tokens);
  return t;
}

function denialKind(entry, item) {
  const kind = str(entry.toolDenialKind);
  if (kind === 'user-rejected') return 'blocked_on_human';
  if (kind) return 'tool_denied';
  const text = typeof item.content === 'string' ? item.content : JSON.stringify(item.content ?? '');
  if (/^(PreToolUse:\w+ hook error|Permission to use \S+ (has been )?denied)/.test(text)) return 'tool_denied';
  return 'tool_error';
}

/**
 * One journal (the main session or one subagent) -> its metrics.
 * Active time is the span minus idle stretches: from a turn's end (end_turn or a
 * SubagentHandback) to the next user line that is not a tool result (a new prompt or a resume).
 */
export function analyseJournal(entries, { skipSidechain = false } = {}) {
  const usageById = new Map();
  const toolIds = new Set();
  const tools = Object.create(null);
  const reads = [];
  const writes = [];
  const errors = Object.fromEntries(ERROR_KINDS.map((k) => [k, 0]));
  const launches = [];
  const messagesTo = [];
  let handbacks = 0;
  let first = null;
  let last = null;
  let idleStart = null;
  let idleMs = 0;

  for (const e of entries) {
    if (skipSidechain && e.isSidechain === true) continue;
    const t = ms(e.timestamp);
    if (t !== null) {
      if (first === null || t < first) first = t;
      if (last === null || t > last) last = t;
    }
    if (e.type === 'system' && e.subtype === 'api_error') errors.api_error++;

    if (e.type === 'assistant' && e.message && typeof e.message === 'object') {
      const m = e.message;
      if (e.isApiErrorMessage === true) errors.api_error++;
      if (idleStart !== null && t !== null) {
        idleMs += Math.max(0, t - idleStart);
        idleStart = null;
      }
      const model = str(m.model);
      if (m.usage && typeof m.usage === 'object' && model !== '<synthetic>') {
        // Without any id the line cannot be matched to another one: it gets a key of its own.
        const key = str(m.id) || str(e.requestId) || str(e.uuid) || Symbol('line');
        const u = usageOf(m.usage);
        const prev = usageById.get(key);
        // Repeated lines of one response carry the same usage; keep the largest per field.
        if (prev) for (const k of Object.keys(u)) prev.tokens[k] = Math.max(prev.tokens[k], u[k]);
        else usageById.set(key, { model: model || 'unknown', tokens: u });
      }
      let endsTurn = m.stop_reason === 'end_turn';
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c?.type !== 'tool_use' || toolIds.has(c.id)) continue;
        toolIds.add(c.id);
        const name = str(c.name) || 'unknown';
        tools[name] = (tools[name] ?? 0) + 1;
        const input = c.input && typeof c.input === 'object' ? c.input : {};
        if (PATH_TOOLS.has(name)) {
          const p = str(input.file_path) || str(input.notebook_path);
          if (p) (WRITE_TOOLS.has(name) ? writes : reads).push(p);
        }
        if (name === 'AskUserQuestion') errors.blocked_on_human++;
        if (name === 'Agent' || name === 'Task') {
          launches.push({ toolUseId: str(c.id), at: t, name: str(input.name), type: str(input.subagent_type) });
        }
        if (name === 'SendMessage') messagesTo.push({ to: str(input.to) || str(input.recipient), at: t });
        if (HANDBACK_TOOLS.has(name)) {
          handbacks++;
          endsTurn = true;
        }
      }
      if (endsTurn && t !== null) idleStart = t;
    }

    if (e.type === 'user' && e.message && typeof e.message === 'object') {
      const content = e.message.content;
      const items = Array.isArray(content) ? content : [];
      const isToolResult = items.some((c) => c?.type === 'tool_result');
      for (const c of items) if (c?.type === 'tool_result' && c.is_error === true) errors[denialKind(e, c)]++;
      if (!isToolResult && idleStart !== null && t !== null) {
        idleMs += Math.max(0, t - idleStart);
        idleStart = null;
      }
    }
  }
  if (idleStart !== null && last !== null) idleMs += Math.max(0, last - idleStart);

  const tokens = emptyTokens();
  const tokensByModel = Object.create(null);
  for (const { model, tokens: u } of usageById.values()) {
    if (!tokensByModel[model]) tokensByModel[model] = emptyTokens();
    const bucket = tokensByModel[model];
    for (const k of Object.keys(u)) {
      tokens[k] += u[k];
      bucket[k] += u[k];
    }
  }
  const spanMs = first !== null && last !== null ? last - first : 0;
  return {
    first,
    last,
    spanMs,
    activeMs: Math.max(0, spanMs - idleMs),
    responses: usageById.size,
    tokens,
    tokensByModel,
    tools,
    toolCalls: toolIds.size,
    reads,
    writes,
    errors,
    launches,
    messagesTo,
    handbacks,
  };
}

/** Validate the --prices JSON: { "<model id or prefix>": { input, output, cache_write, cache_read, cache_write_1h? } } in USD per million tokens. */
export function parsePrices(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let obj;
  try {
    obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new Error('--prices is not valid JSON');
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('--prices must be an object keyed by model');
  const out = Object.create(null);
  for (const [model, p] of Object.entries(obj)) {
    const ok = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (!p || !['input', 'output', 'cache_write', 'cache_read'].every((k) => ok(p[k]))) {
      throw new Error(`--prices: ${model} needs numeric input, output, cache_write and cache_read (USD per million tokens)`);
    }
    if (p.cache_write_1h !== undefined && !ok(p.cache_write_1h)) throw new Error(`--prices: ${model}.cache_write_1h must be a number`);
    out[model] = { input: p.input, output: p.output, cache_write: p.cache_write, cache_read: p.cache_read, cache_write_1h: p.cache_write_1h ?? p.cache_write };
  }
  return out;
}

/** Exact model id first, else the longest price key the model id starts with. */
export function priceFor(model, prices) {
  if (!prices) return null;
  if (Object.hasOwn(prices, model)) return prices[model];
  let best = null;
  for (const key of Object.keys(prices)) if (model.startsWith(key) && (!best || key.length > best.length)) best = key;
  return best ? prices[best] : null;
}

/** USD for a per-model token map; null with the unpriced models when any model with tokens has no price. */
export function costOf(tokensByModel, prices) {
  if (!prices) return { usd: null, unpriced: [] };
  let usd = 0;
  const unpriced = [];
  for (const [model, t] of Object.entries(tokensByModel)) {
    if (totalTokens(t) === 0) continue;
    const p = priceFor(model, prices);
    if (!p) {
      unpriced.push(model);
      continue;
    }
    const cw5m = t.cache_creation - t.cache_creation_1h;
    usd += (t.input * p.input + cw5m * p.cache_write + t.cache_creation_1h * p.cache_write_1h + t.cache_read * p.cache_read + t.output * p.output) / 1e6;
  }
  return unpriced.length ? { usd: null, unpriced } : { usd, unpriced };
}

export const cacheRatio = (t) => {
  const denom = t.input + t.cache_creation + t.cache_read;
  return denom === 0 ? null : t.cache_read / denom;
};

const addTokens = (a, b) => {
  for (const k of Object.keys(a)) a[k] += b[k];
  return a;
};

/**
 * Whole session -> report.
 * main: entries of <session>.jsonl; agents: [{ agentId, meta, entries }] from <session>/subagents/.
 */
export function analyseSession({ sessionId = null, main = [], agents = [] }, { prices = null, useful = null, usefulLabel = null } = {}) {
  const mainStats = analyseJournal(main, { skipSidechain: true });
  const subStats = agents.map((a) => ({ ...a, stats: analyseJournal(a.entries) }));
  const allStats = [mainStats, ...subStats.map((s) => s.stats)];

  const launchByToolUse = new Map();
  const messages = [];
  for (const s of allStats) {
    for (const l of s.launches) launchByToolUse.set(l.toolUseId, l);
    messages.push(...s.messagesTo);
  }

  const dominantModel = (byModel) =>
    Object.entries(byModel).sort((a, b) => totalTokens(b[1]) - totalTokens(a[1]))[0]?.[0] ?? null;

  const row = (id, type, description, model, launchedAt, stats, resumes) => {
    const cost = costOf(stats.tokensByModel, prices);
    return {
      id,
      type,
      description,
      model,
      launched_at: launchedAt,
      started_at: stats.first,
      ended_at: stats.last,
      span_ms: stats.spanMs,
      active_ms: stats.activeMs,
      responses: stats.responses,
      tokens: { ...stats.tokens, total: totalTokens(stats.tokens) },
      cache_ratio: cacheRatio(stats.tokens),
      tool_calls: stats.toolCalls,
      tools: stats.tools,
      resumes,
      handbacks: stats.handbacks,
      errors: stats.errors,
      writes: [...new Set(stats.writes)],
      cost_usd: cost.usd,
      unpriced_models: cost.unpriced,
    };
  };

  const rows = [
    row('main', 'main', 'coordinating session', dominantModel(mainStats.tokensByModel), mainStats.first, mainStats, 0),
  ];
  for (const s of subStats) {
    const meta = s.meta && typeof s.meta === 'object' ? s.meta : {};
    const launch = launchByToolUse.get(str(meta.toolUseId));
    const names = new Set([s.agentId, launch?.name].filter(Boolean));
    const resumes = messages.filter((m) => names.has(m.to)).length;
    rows.push(
      row(
        s.agentId,
        str(meta.agentType) || launch?.type || 'unknown',
        str(meta.description),
        str(meta.model) || dominantModel(s.stats.tokensByModel),
        launch?.at ?? s.stats.first,
        s.stats,
        resumes,
      ),
    );
  }
  const subs = rows.slice(1).sort((a, b) => (a.launched_at ?? 0) - (b.launched_at ?? 0));

  // Totals.
  const tokens = emptyTokens();
  const tools = Object.create(null);
  const errors = Object.fromEntries(ERROR_KINDS.map((k) => [k, 0]));
  const byModel = Object.create(null);
  for (const s of allStats) {
    addTokens(tokens, s.tokens);
    for (const [n, c] of Object.entries(s.tools)) tools[n] = (tools[n] ?? 0) + c;
    for (const k of ERROR_KINDS) errors[k] += s.errors[k];
    for (const [m, t] of Object.entries(s.tokensByModel)) byModel[m] = addTokens(byModel[m] ?? emptyTokens(), t);
  }
  const totalCost = costOf(byModel, prices);

  // Time.
  const starts = allStats.map((s) => s.first).filter((v) => v !== null);
  const ends = allStats.map((s) => s.last).filter((v) => v !== null);
  const sessionStart = starts.length ? Math.min(...starts) : null;
  const sessionEnd = ends.length ? Math.max(...ends) : null;
  const subStarts = subs.map((r) => r.launched_at).filter((v) => v !== null);
  const subEnds = subs.map((r) => r.ended_at).filter((v) => v !== null);
  const windowMs = subStarts.length && subEnds.length ? Math.max(...subEnds) - Math.min(...subStarts) : null;
  const subActive = subs.reduce((s, r) => s + r.active_ms, 0);
  const critical = subs.reduce((best, r) => (!best || r.active_ms > best.active_ms ? r : best), null);

  // Duplicated reads: one path read more than once, by one agent or several.
  const readMap = new Map();
  const addReads = (id, list) => {
    for (const p of list) {
      const entry = readMap.get(p) ?? { path: p, reads: 0, by: Object.create(null) };
      entry.reads++;
      entry.by[id] = (entry.by[id] ?? 0) + 1;
      readMap.set(p, entry);
    }
  };
  addReads('main', mainStats.reads);
  for (const s of subStats) addReads(s.agentId, s.stats.reads);
  const duplicatedReads = [...readMap.values()]
    .filter((r) => r.reads > 1)
    .sort((a, b) => b.reads - a.reads || a.path.localeCompare(b.path));

  const usefulCount = Number.isInteger(useful) && useful > 0 ? useful : null;
  return {
    session_id: sessionId,
    session_start: sessionStart,
    session_end: sessionEnd,
    session_wall_ms: sessionStart !== null && sessionEnd !== null ? sessionEnd - sessionStart : 0,
    workflow_window_ms: windowMs,
    agents_count: subs.length,
    agents: [rows[0], ...subs],
    totals: {
      tokens: { ...tokens, total: totalTokens(tokens) },
      cache_ratio: cacheRatio(tokens),
      tool_calls: Object.values(tools).reduce((s, c) => s + c, 0),
      tools,
      errors,
      resumes: subs.reduce((s, r) => s + r.resumes, 0),
      cost_usd: totalCost.usd,
      unpriced_models: totalCost.unpriced,
      priced: prices !== null,
    },
    parallelism: windowMs ? subActive / windowMs : null,
    critical_path: critical ? { id: critical.id, type: critical.type, active_ms: critical.active_ms } : null,
    useful: usefulCount === null ? null : { count: usefulCount, label: usefulLabel || 'output', usd_each: totalCost.usd === null ? null : totalCost.usd / usefulCount },
    duplicated_reads: duplicatedReads,
  };
}

// ---------- rendering ----------

const fmtInt = (n) => (n === null || n === undefined ? 'n/a' : Math.round(n).toLocaleString('en-US'));
const fmtPct = (r) => (r === null || r === undefined ? 'n/a' : `${(r * 100).toFixed(1)}%`);
export const fmtUsd = (n) => (n === null || n === undefined ? 'n/a' : `$${n.toFixed(n < 1 ? 4 : 2)}`);
export function fmtDuration(msValue) {
  if (msValue === null || msValue === undefined) return 'n/a';
  const s = Math.round(msValue / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}h ${m}m ${sec}s` : m ? `${m}m ${sec}s` : `${sec}s`;
}
const fmtTime = (t) => (t === null || t === undefined ? 'n/a' : `${new Date(t).toISOString().slice(0, 19)}Z`);
// Journal values (descriptions, labels) are typed by people: keep a cell on one line and inert.
// Cut first, then escape, so a cut never leaves a lone backslash; [ ] ( ) ! are escaped (not
// dropped, paths like app/(group)/[id] stay readable), so a cell cannot form a link or an image.
export const cell = (s, max = 100) =>
  String(s ?? '')
    .slice(0, max)
    .replace(/[\r\n|`<>]/g, ' ')
    .replace(/[\\[\]()!]/g, '\\$&');
const errText = (e) =>
  ERROR_KINDS.filter((k) => e[k] > 0)
    .map((k) => `${k} ${e[k]}`)
    .join(', ') || '0';
const toolText = (tools) =>
  Object.entries(tools)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([n, c]) => `${n} ${c}`)
    .join(', ') || '-';

/** A path relative to root when it lies inside it, else with the home folder as "~"; one cell, never cut short. */
export function shortPath(p, root, home = null) {
  let out = p;
  if (root && p.startsWith(`${root}/`)) out = p.slice(root.length + 1);
  else if (home && p.startsWith(`${home}/`)) out = `~/${p.slice(home.length + 1)}`;
  return cell(out, 400);
}

export function render(report, { root = null, home = null } = {}) {
  const t = report.totals;
  const out = [`## Workflow retro: metrics for session ${cell(report.session_id ?? 'unknown')}`, ''];
  out.push(
    `- Agents: ${report.agents_count} subagents plus the main session`,
    `- Tokens: ${fmtInt(t.tokens.total)} total (input ${fmtInt(t.tokens.input)}, cache write ${fmtInt(t.tokens.cache_creation)}, cache read ${fmtInt(t.tokens.cache_read)}, output ${fmtInt(t.tokens.output)})`,
    `- Cache efficiency: ${fmtPct(t.cache_ratio)} (cache_read / (input + cache_creation + cache_read))`,
    `- Cost: ${fmtUsd(t.cost_usd)}${t.priced ? (t.unpriced_models.length ? ` (no price for ${t.unpriced_models.map(cell).join(', ')})` : '') : ' (no --prices given)'}`,
  );
  if (report.useful) out.push(`- Per ${cell(report.useful.label)}: ${fmtUsd(report.useful.usd_each)} (${report.useful.count} ${cell(report.useful.label)})`);
  out.push(
    `- Session wall-clock: ${fmtDuration(report.session_wall_ms)} (${fmtTime(report.session_start)} to ${fmtTime(report.session_end)})`,
    `- Workflow window (first subagent launch to last subagent line): ${fmtDuration(report.workflow_window_ms)}`,
    `- Parallelism factor: ${report.parallelism === null ? 'n/a' : report.parallelism.toFixed(2)} (sum of subagent active time / workflow window)`,
    `- Critical path: ${report.critical_path ? `${cell(report.critical_path.id)} (${cell(report.critical_path.type)}), ${fmtDuration(report.critical_path.active_ms)} active` : 'n/a'}`,
    `- Tool calls: ${fmtInt(t.tool_calls)} (${toolText(t.tools)})`,
    `- Failures: ${errText(t.errors)}`,
    `- Resumes of subagents: ${t.resumes}`,
    '',
    '### Metrics per agent',
    '',
    '| Agent | Type | Model | Active | Span | Calls | Input | Cache write | Cache read | Output | Total | Cache % | Resumes | Failures | Cost |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|',
  );
  for (const a of report.agents) {
    out.push(
      `| ${cell(a.id)} | ${cell(a.type)} | ${cell(a.model ?? 'n/a')} | ${fmtDuration(a.active_ms)} | ${fmtDuration(a.span_ms)} | ${a.tool_calls} | ${fmtInt(a.tokens.input)} | ${fmtInt(a.tokens.cache_creation)} | ${fmtInt(a.tokens.cache_read)} | ${fmtInt(a.tokens.output)} | ${fmtInt(a.tokens.total)} | ${fmtPct(a.cache_ratio)} | ${a.resumes} | ${errText(a.errors)} | ${fmtUsd(a.cost_usd)} |`,
    );
  }
  out.push('', '### Launch order', '', '| # | Launched (UTC) | Agent | Type | Description | Handbacks | Tool calls by tool |', '|---:|---|---|---|---|---:|---|');
  report.agents.slice(1).forEach((a, i) => {
    out.push(`| ${i + 1} | ${fmtTime(a.launched_at)} | ${cell(a.id)} | ${cell(a.type)} | ${cell(a.description)} | ${a.handbacks} | ${toolText(a.tools)} |`);
  });
  if (report.agents.length === 1) out.push('| - | - | no subagents in this session | | | | |');
  out.push('', `Main session tool calls: ${toolText(report.agents[0].tools)}`, '', '### Duplicated reads', '');
  if (report.duplicated_reads.length === 0) out.push('No file was read more than once.');
  else {
    out.push('| File | Reads | By agent |', '|---|---:|---|');
    for (const r of report.duplicated_reads.slice(0, 25)) {
      const by = Object.entries(r.by)
        .map(([id, c]) => `${cell(id)} ${c}`)
        .join(', ');
      out.push(`| ${shortPath(r.path, root, home)} | ${r.reads} | ${by} |`);
    }
    if (report.duplicated_reads.length > 25) out.push('', `${report.duplicated_reads.length - 25} more files not shown (see --json).`);
  }
  out.push('', '### Files written per agent', '');
  const writers = report.agents.filter((a) => a.writes.length > 0);
  if (writers.length === 0) out.push('No Edit or Write calls.');
  for (const a of writers) out.push(`- ${cell(a.id)} (${cell(a.type)}): ${a.writes.map((p) => shortPath(p, root, home)).join(', ')}`);
  return `${out.join('\n')}\n`;
}

// ---------- ledger ----------

export const LEDGER_HEADER = [
  '# Workflow retro ledger',
  '',
  'One line per `/workflow-retro` run, appended by `.claude/skills/workflow-retro/scripts/retro.mjs --ledger`.',
  'Compare runs of the same workflow to see whether a change to an agent paid off.',
  'Parallelism is the sum of agent active time divided by the workflow window: above 1 the agents overlapped, below 1 the run waited.',
  '',
  '| Date | Workflow | Agents | Total tokens | Cost | Cache % | Resumes | Tool calls | Parallelism | Top recommendation |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---|',
  '',
].join('\n');

export function ledgerLine(report, { date, label, recommendation }) {
  const t = report.totals;
  return `| ${cell(date)} | ${cell(label)} | ${report.agents_count} | ${fmtInt(t.tokens.total)} | ${fmtUsd(t.cost_usd)} | ${fmtPct(t.cache_ratio)} | ${t.resumes} | ${fmtInt(t.tool_calls)} | ${report.parallelism === null ? 'n/a' : report.parallelism.toFixed(2)} | ${cell(recommendation || '-', 200)} |\n`;
}

/** The only folder the ledger may live in, relative to the repository root. */
export const LEDGER_DIR = ['docs', 'retros'];

/**
 * The ledger may only be a Markdown file directly inside docs/retros/ of the repository root, so
 * an agent-built --ledger can never append to AGENTS.md, .claude/** or any other instruction file.
 * Pure path check; the CLI also refuses symlinks before writing. Returns the absolute path or null.
 */
export function ledgerPathInside(root, target, { resolve, relative, isAbsolute }) {
  if (!root || !target || !str(target).endsWith('.md')) return null;
  const abs = resolve(root, target);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  // Compare the real parent folder, not a text split: on POSIX a backslash is part of a file name.
  if (resolve(abs, '..') !== resolve(root, ...LEDGER_DIR)) return null;
  return abs;
}

/** Claude Code's project folder name for a cwd: every non-alphanumeric character becomes "-". */
export const projectFolderName = (cwd) => str(cwd).replace(/[^A-Za-z0-9]/g, '-');
