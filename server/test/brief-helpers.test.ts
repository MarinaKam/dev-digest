import type { BlastRadius, BriefModelOutput, Risk } from '@devdigest/shared';
import { describe, expect, it } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import {
  allowedPaths,
  blastFacts,
  buildBriefFacts,
  capAndOrder,
  changedRanges,
  checkPaths,
  countMessages,
  classifyBriefError,
  BriefPostCallError,
  failedUsage,
  fitBriefToBudget,
  isLinkedIssueMissing,
  parseStoredBrief,
  snapLinesToRanges,
  toBriefError,
  toBriefLogRecord,
  toBriefView,
  toPrBrief,
  type BriefInput,
} from '../src/modules/brief/helpers.js';
import { BRIEF_INPUT_BUDGET } from '../src/modules/brief/constants.js';
import { BRIEF_SYSTEM, buildBriefMessages } from '../src/modules/brief/prompt.js';
import type { BriefFacts, BriefGeneration } from '../src/modules/brief/types.js';

const count = (t: string): number => Math.ceil(t.length / 4);

function blast(over: Partial<BlastRadius> = {}): BlastRadius {
  return {
    changed_symbols: [{ name: 'f', file: 'src/a.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'f',
        callers: [{ name: 'g', file: 'src/caller.ts', line: 3, endpoints: [], crons: [] }],
        endpoints_affected: [],
        crons_affected: [],
      },
    ],
    summary: '1 symbol, 1 caller',
    degraded: false,
    reason: null,
    index_status: 'full',
    indexed_sha: 'abc',
    history: [],
    limits: { max_callers_per_symbol: 10, bfs_depth: 1 },
    ...over,
  };
}

function input(over: Partial<BriefInput> = {}): BriefInput {
  return {
    intent: { intent: 'Intent', in_scope: [], out_of_scope: [] },
    blast: blast(),
    files: [
      { path: 'src/a.ts', additions: 10, deletions: 2, role: 'core' },
      { path: 'src/index.ts', additions: 1, deletions: 1, role: 'wiring' },
      { path: 'test/a.test.ts', additions: 5, deletions: 0, role: 'tests' },
      { path: 'README.md', additions: 2, deletions: 0, role: 'docs' },
    ],
    title: 'Title',
    description: 'Fixes #12',
    linkedIssue: { number: 12, title: 'Issue', body: 'body', state: 'open' },
    specs: [{ path: 'docs/s.md', text: 'spec' }],
    ...over,
  };
}

describe('buildBriefFacts', () => {
  it('buildBriefInput takes only the Provenance inputs', () => {
    const withPatch = input({
      files: [{ path: 'a.ts', additions: 1, deletions: 0, role: 'core', patch: 'SECRET' } as BriefInput['files'][number]],
    });
    const { facts, missing } = buildBriefFacts(withPatch);
    expect(JSON.stringify(facts)).not.toContain('SECRET');
    expect(Object.keys(facts.files[0] ?? {}).sort()).toEqual(['additions', 'deletions', 'path', 'ranges', 'role']);
    expect(missing).toEqual([]);
  });

  it('records missing intent, blast, specs and linked issue', () => {
    const { missing } = buildBriefFacts(input({ intent: null, blast: null, specs: [], linkedIssue: null }));
    expect(missing).toEqual(['intent', 'blast', 'specs', 'linked_issue']);
  });
});

describe('blastFacts', () => {
  it('throw / degraded no_data → missing blast, blast_summary null; partial → present', () => {
    expect(blastFacts(null)).toBeNull();
    const empty = { changed_symbols: [], downstream: [], degraded: true };
    expect(blastFacts(blast({ ...empty, reason: 'no_data' }))).toBeNull();
    expect(blastFacts(blast({ ...empty, reason: 'read_error' }))).toBeNull();
    expect(blastFacts(blast({ ...empty, reason: 'index_partial' }))?.summary).toBe('1 symbol, 1 caller');
    expect(blastFacts(blast({ degraded: true, reason: 'no_data' }))).not.toBeNull();
    expect(buildBriefFacts(input({ blast: blast({ ...empty, reason: 'no_data' }) })).missing).toContain('blast');
  });
});

describe('isLinkedIssueMissing', () => {
  it('ref + no issue → true; no ref → false', () => {
    expect(isLinkedIssueMissing('closes #5', null)).toBe(true);
    expect(isLinkedIssueMissing('see #5', null)).toBe(true);
    expect(isLinkedIssueMissing('no reference', null)).toBe(false);
    expect(isLinkedIssueMissing('', null)).toBe(false);
    expect(isLinkedIssueMissing('closes #5', { number: 5, title: 't', body: '', state: 'open' })).toBe(false);
  });
});

describe('specs', () => {
  it('shared path appears once', () => {
    // the union is made by the service; the facts keep exactly what they are given
    const { facts } = buildBriefFacts(input({ specs: [{ path: 'docs/s.md', text: 'x' }] }));
    const user = buildBriefMessages(facts)[1]?.content ?? '';
    expect(user.match(/source="spec:docs\/s\.md"/g)?.length).toBe(1);
  });
});

function bigFacts(): BriefFacts {
  const files = Array.from({ length: 40 }, (_, i) => ({
    path: `src/mod${i}/file.ts`,
    additions: i + 1,
    deletions: 0,
    role: 'core' as const,
  }));
  const tests = Array.from({ length: 20 }, (_, i) => ({
    path: `test/t${i}.test.ts`,
    additions: 1,
    deletions: 0,
    role: 'tests' as const,
  }));
  return buildBriefFacts(
    input({
      files: [...files, ...tests],
      description: 'd'.repeat(3000),
      linkedIssue: { number: 1, title: 't', body: 'b'.repeat(3000), state: 'open' },
      specs: [
        { path: 'docs/small.md', text: 's'.repeat(400) },
        { path: 'docs/big.md', text: 'B'.repeat(4000) },
      ],
    }),
  ).facts;
}

describe('fitBriefToBudget', () => {
  const total = (f: BriefFacts): number =>
    buildBriefMessages(f).reduce((s, m) => s + count(m.content), 0);

  it('fits already: nothing trimmed', () => {
    const r = fitBriefToBudget(bigFacts(), count, BRIEF_SYSTEM, 100_000);
    expect(r.trimmed).toEqual([]);
    expect(r.tokens).toBe(total(bigFacts()));
  });

  it('trims in NFR-1 order, stops when it fits, records trimmed[]', () => {
    const facts = bigFacts();
    const full = total(facts);
    // after dropping the biggest spec only
    const oneSpec = fitBriefToBudget(facts, count, BRIEF_SYSTEM, full - 500);
    expect(oneSpec.trimmed).toEqual(['specs']);
    expect(oneSpec.facts.specs.map((s) => s.path)).toEqual(['docs/small.md']);
    expect(oneSpec.tokens).toBeLessThanOrEqual(full - 500);
    // needs issue + description too
    const more = fitBriefToBudget(facts, count, BRIEF_SYSTEM, 1100);
    expect(more.trimmed.slice(0, 3)).toEqual(['specs', 'linked_issue_body', 'description']);
    expect(more.facts.description.length).toBe(500);
    expect(more.tokens).toBeLessThanOrEqual(1100);
  });

  it('collapses secondary files into per-role counts, keeps core and wiring lines', () => {
    const facts = bigFacts();
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM, 1000);
    expect(r.trimmed).toContain('secondary_files');
    expect(r.facts.omittedRoles.tests).toBe(20);
    expect(r.facts.files.every((f) => f.role === 'core' || f.role === 'wiring')).toBe(true);
    expect(r.facts.intent).toEqual(facts.intent);
    expect(r.facts.title).toBe(facts.title);
    expect(r.facts.blast?.summary).toBe(facts.blast?.summary);
  });

  it('never-trimmed over budget → files_capped keeps the largest core files', () => {
    const r = fitBriefToBudget(bigFacts(), count, BRIEF_SYSTEM, 700);
    expect(r.trimmed.at(-1)).toBe('files_capped');
    expect(r.tokens).toBeLessThanOrEqual(700);
    expect(r.facts.files.length).toBeLessThan(40);
    expect(r.facts.files.map((f) => f.path)).toContain('src/mod39/file.ts');
    expect(r.facts.filesOmitted).toBeGreaterThan(0);
  });

  it('cuts blast callers to the top by count, keeping the summary', () => {
    const callers = Array.from({ length: 30 }, (_, i) => ({
      name: `c${i}`,
      file: i < 8 ? 'src/hot.ts' : `src/f${i}.ts`,
      line: i + 1,
      endpoints: [],
      crons: [],
    }));
    const { facts } = buildBriefFacts(
      input({ blast: blast({ downstream: [{ symbol: 'f', callers, endpoints_affected: [], crons_affected: [] }] }) }),
    );
    const full = total(facts);
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM, full - 50);
    expect(r.trimmed).toContain('blast_callers');
    expect(r.facts.blast?.callers).toHaveLength(5);
    expect(r.facts.blast?.callers.every((c) => c.file === 'src/hot.ts')).toBe(true);
  });

  it('counts with the real tokenizer', () => {
    const tk = new TiktokenTokenizer();
    const r = fitBriefToBudget(bigFacts(), (t) => tk.count(t), BRIEF_SYSTEM, 8000);
    expect(r.tokens).toBeLessThanOrEqual(8000);
    expect(r.tokens).toBe(buildBriefMessages(r.facts).reduce((s, m) => s + tk.count(m.content), 0));
  });
});

describe('fitBriefToBudget: over_budget_cut (I1: the model input never exceeds the budget)', () => {
  const BUDGET = BRIEF_INPUT_BUDGET;
  const chars = (tokens: number): number => tokens * 4;
  const total = (f: BriefFacts, counter: (t: string) => number = count): number =>
    countMessages(buildBriefMessages(f), counter);
  /** Facts with only the never-trimmed texts and no files, so no earlier step can help. */
  const bare = (over: Partial<BriefInput> = {}): BriefFacts =>
    buildBriefFacts(input({ files: [], specs: [], linkedIssue: null, description: '', ...over })).facts;
  const huge = (tokens: number): string => 'w'.repeat(chars(tokens));
  const userOf = (f: BriefFacts): string => buildBriefMessages(f)[1]?.content ?? '';

  it('(a) Intent text alone 4x the budget: cut to fit, marked, wrapper intact', () => {
    const facts = bare({ intent: { intent: huge(4 * BUDGET), in_scope: ['s'], out_of_scope: [] } });
    expect(total(facts)).toBeGreaterThan(BUDGET); // the original regression: it used to go out as it was
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.tokens).toBe(total(r.facts));
    expect(r.trimmed).toEqual(['over_budget_cut']);
    expect(r.facts.intent?.intent.endsWith('…')).toBe(true);
    expect(r.facts.title).toBe(facts.title);
    expect(r.facts.blast?.summary).toBe(facts.blast?.summary);
    expect(userOf(r.facts)).toContain('…\n</untrusted>'); // the marker sits inside the block, the wrapper is whole
    expect(userOf(r.facts).match(/<untrusted /g)?.length).toBe(userOf(r.facts).match(/<\/untrusted>/g)?.length);
    // it keeps as much as fits: one more character would not
    expect(BUDGET - r.tokens).toBeLessThan(3);
  });

  it('(a2) huge in_scope / out_of_scope lists are cut too, not only the intent sentence', () => {
    const facts = bare({
      intent: { intent: 'short', in_scope: Array.from({ length: 50 }, () => huge(500)), out_of_scope: [huge(2000)] },
    });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed).toEqual(['over_budget_cut']);
    expect(r.facts.intent?.intent).toBe('short');
  });

  it('(b) title alone over the budget: only the title is cut, the small Intent and summary stay byte-identical', () => {
    const facts = bare({ title: huge(3 * BUDGET) });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed).toEqual(['over_budget_cut']);
    expect(r.facts.title.endsWith('…')).toBe(true);
    expect(r.facts.title.length).toBeGreaterThan(1000); // cut to what fits, not to nothing
    expect(r.facts.intent).toEqual(facts.intent);
    expect(r.facts.blast?.summary).toBe(facts.blast?.summary);
  });

  it('(c) blast summary alone over the budget: only the summary is cut, the small Intent and title stay byte-identical', () => {
    const facts = bare({ blast: blast({ summary: huge(3 * BUDGET) }) });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed).toEqual(['over_budget_cut']);
    expect(r.facts.blast?.summary.endsWith('…')).toBe(true);
    expect(r.facts.blast?.summary.length).toBeGreaterThan(1000);
    expect(r.facts.intent).toEqual(facts.intent);
    expect(r.facts.title).toBe(facts.title);
  });

  it('(c2) two huge texts are both cut (to a common level), the small third one stays intact', () => {
    const facts = bare({
      intent: { intent: huge(3 * BUDGET), in_scope: [], out_of_scope: [] },
      title: huge(2 * BUDGET),
    });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed).toEqual(['over_budget_cut']);
    expect(r.facts.intent?.intent.endsWith('…')).toBe(true);
    expect(r.facts.title.endsWith('…')).toBe(true);
    expect(r.facts.blast?.summary).toBe(facts.blast?.summary);
    // the larger one is cut at least as far as the smaller one (same level, within a token of rounding)
    expect(Math.abs((r.facts.intent?.intent.length ?? 0) - r.facts.title.length)).toBeLessThan(8);
  });

  it('(d) huge Intent + huge blast summary + 300 core files: still fits, Intent goes first', () => {
    const files = Array.from({ length: 300 }, (_, i) => ({
      path: `src/mod${i}/file.ts`,
      additions: 5,
      deletions: 1,
      role: 'core' as const,
    }));
    const facts = bare({
      files,
      intent: { intent: huge(2 * BUDGET), in_scope: [], out_of_scope: [] },
      blast: blast({ summary: huge(2 * BUDGET) }),
    });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed.slice(-2)).toEqual(['files_capped', 'over_budget_cut']);
    // the Intent alone left no room; the summary was cut only as far as needed after it
    expect(r.facts.intent?.intent.length).toBeLessThan(huge(2 * BUDGET).length);
    expect(r.tokens).toBe(total(r.facts));
  });

  it('(e) specs, issue and description huge AND huge Intent: earlier steps run first, in order', () => {
    const facts = bare({
      files: Array.from({ length: 300 }, (_, i) => ({ path: `src/m${i}/f.ts`, additions: 5, deletions: 1, role: 'core' as const })),
      intent: { intent: huge(2 * BUDGET), in_scope: [], out_of_scope: [] },
      description: huge(3000),
      linkedIssue: { number: 1, title: 't', body: huge(3000), state: 'open' },
      specs: [
        { path: 'docs/a.md', text: huge(BUDGET) },
        { path: 'docs/b.md', text: huge(BUDGET) },
      ],
    });
    const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.trimmed).toEqual(['specs', 'linked_issue_body', 'description', 'files_capped', 'over_budget_cut']);
    expect(r.facts.specs).toEqual([]);
  });

  it('(f) exactly at the budget: no cut; one token under: cut and it fits', () => {
    const facts = bare({ intent: { intent: huge(1000), in_scope: [], out_of_scope: [] } });
    const t = total(facts);
    const exact = fitBriefToBudget(facts, count, BRIEF_SYSTEM, t);
    expect(exact.trimmed).toEqual([]);
    expect(exact.tokens).toBe(t);
    expect(exact.facts).toEqual(facts);
    const under = fitBriefToBudget(facts, count, BRIEF_SYSTEM, t - 1);
    expect(under.trimmed).toEqual(['over_budget_cut']);
    expect(under.tokens).toBeLessThanOrEqual(t - 1);
  });

  it('(g) property: 50 seeded size combinations always fit, and the cut appears only when it was needed', () => {
    let seed = 20261206;
    const rand = (max: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % (max + 1);
    };
    let cuts = 0;
    for (let i = 0; i < 50; i++) {
      const orig = {
        intent: { intent: 'i'.repeat(rand(60_000)), in_scope: ['x'.repeat(rand(5_000))], out_of_scope: [] as string[] },
        summary: 's'.repeat(rand(60_000)),
        title: 't'.repeat(rand(60_000)),
      };
      const files = Array.from({ length: rand(300) }, (_, k) => ({
        path: `src/m${k}/f.ts`,
        additions: 1 + rand(50),
        deletions: rand(5),
        role: 'core' as const,
      }));
      const facts = bare({
        files,
        intent: orig.intent,
        blast: blast({ summary: orig.summary }),
        title: orig.title,
        description: 'd'.repeat(rand(20_000)),
        specs: [{ path: 'docs/s.md', text: 'p'.repeat(rand(40_000)) }],
      });
      const r = fitBriefToBudget(facts, count, BRIEF_SYSTEM);
      expect(r.tokens, `case ${i}`).toBeLessThanOrEqual(BUDGET);
      expect(r.tokens, `case ${i}`).toBe(total(r.facts));
      const touched =
        r.facts.title !== orig.title ||
        r.facts.blast?.summary !== orig.summary ||
        JSON.stringify(r.facts.intent) !== JSON.stringify(orig.intent);
      expect(r.trimmed.includes('over_budget_cut'), `case ${i}`).toBe(touched);
      if (touched) {
        cuts++;
        // needed: with the three texts put back the input would not fit
        const restored: BriefFacts = {
          ...r.facts,
          title: orig.title,
          intent: orig.intent,
          blast: r.facts.blast ? { ...r.facts.blast, summary: orig.summary } : null,
        };
        expect(total(restored), `case ${i}`).toBeGreaterThan(BUDGET);
      }
      // a text under 10% of the budget stays whole when the other two alone can absorb the overflow
      const small = (text: string): boolean => count(text) < BUDGET / 10;
      const minimal = (keep: 'intent' | 'summary' | 'title'): BriefFacts => ({
        ...facts,
        intent: keep === 'intent' ? orig.intent : { intent: '…', in_scope: [], out_of_scope: [] },
        blast: facts.blast ? { ...facts.blast, summary: keep === 'summary' ? orig.summary : '…' } : null,
        title: keep === 'title' ? orig.title : '…',
      });
      const roomFor = (keep: 'intent' | 'summary' | 'title'): boolean => total(minimal(keep)) <= BUDGET;
      const smallIntent = small([orig.intent.intent, ...orig.intent.in_scope].join('')) && roomFor('intent');
      if (r.trimmed.includes('over_budget_cut')) {
        if (smallIntent) expect(r.facts.intent, `case ${i} intent`).toEqual(orig.intent);
        if (small(orig.summary) && roomFor('summary')) expect(r.facts.blast?.summary, `case ${i} summary`).toBe(orig.summary);
        if (small(orig.title) && roomFor('title')) expect(r.facts.title, `case ${i} title`).toBe(orig.title);
      }
    }
    expect(cuts).toBeGreaterThan(5); // the generator does reach the last step
    expect(cuts).toBeLessThan(50); // and does not always
  });

  it('(h) with the real tokenizer: huge Intent fits and the count is the real count', () => {
    const tk = new TiktokenTokenizer();
    const real = (t: string): number => tk.count(t);
    const prose = 'The service validates every request before it touches the store. '.repeat(1600);
    const facts = bare({ intent: { intent: prose, in_scope: [], out_of_scope: [] }, title: prose.slice(0, 20_000) });
    expect(total(facts, real)).toBeGreaterThan(BUDGET);
    const r = fitBriefToBudget(facts, real, BRIEF_SYSTEM);
    expect(r.trimmed).toContain('over_budget_cut');
    expect(r.tokens).toBeLessThanOrEqual(BUDGET);
    expect(r.tokens).toBe(total(r.facts, real));
  });
});

const risk = (over: Partial<Risk>): Risk => ({
  kind: 'k',
  title: 't',
  explanation: 'e',
  severity: 'low',
  file_refs: [],
  ...over,
});

describe('checkPaths', () => {
  const allowed = allowedPaths(buildBriefFacts(input()).facts);

  it('allowed paths: PR files, symbol files and caller files', () => {
    expect([...allowed].sort()).toEqual(
      ['README.md', 'src/a.ts', 'src/caller.ts', 'src/index.ts', 'test/a.test.ts'].sort(),
    );
  });

  it('invented path dropped and counted in dropped_refs; risk dropped only when no ref remains; blast caller file allowed', () => {
    const output: BriefModelOutput = {
      summary: 's',
      risks: [
        risk({ title: 'keep', file_refs: ['src/a.ts:10-12', 'src/invented.ts:3', 'src/caller.ts'] }),
        risk({ title: 'drop', file_refs: ['nowhere.ts:1', 'also/nowhere.ts'] }),
      ],
      review_focus: [
        { file: 'src/a.ts', line: 1, reason: 'r' },
        { file: 'src/invented.ts', line: 1, reason: 'r' },
      ],
    };
    const r = checkPaths(output, allowed);
    expect(r.output.risks.map((x) => x.title)).toEqual(['keep']);
    expect(r.output.risks[0]?.file_refs).toEqual(['src/a.ts:10-12', 'src/caller.ts']);
    expect(r.output.review_focus.map((x) => x.file)).toEqual(['src/a.ts']);
    expect(r.droppedRefs).toBe(1 + 2 + 1);
  });
});

describe('checkPaths: stored paths are the allowed spelling (I3)', () => {
  const allowed = new Set(['src/a.ts', 'src/b/c.ts']);
  const out = (file_refs: string[], file = 'src/a.ts'): BriefModelOutput => ({
    summary: 's',
    risks: [risk({ file_refs })],
    review_focus: [{ file, line: 1, reason: 'r' }],
  });

  it.each([
    ['./src/a.ts', 'src/a.ts'],
    [' src/a.ts ', 'src/a.ts'],
    ['src\\a.ts', 'src/a.ts'],
    ['src//a.ts', 'src/a.ts'],
    ['.//src/a.ts', 'src/a.ts'],
    ['./src/a.ts:10-12', 'src/a.ts:10-12'],
    ['src\\b\\c.ts:7', 'src/b/c.ts:7'],
    [' ./src//b/c.ts:7-9 ', 'src/b/c.ts:7-9'],
  ])('ref %j is stored as %j, in risks and in review_focus', (spelled, stored) => {
    const path = stored.replace(/:\d+(-\d+)?$/, '');
    const r = checkPaths(out([spelled], spelled.replace(/:\d+(-\d+)?\s*$/, '')), allowed);
    expect(r.output.risks[0]?.file_refs).toEqual([stored]);
    expect(r.output.review_focus[0]?.file).toBe(path);
    expect(allowed.has(r.output.review_focus[0]?.file ?? '')).toBe(true);
    expect(r.droppedRefs).toBe(0);
  });

  it('a case difference or a different file stays dropped (matching is case-sensitive)', () => {
    const r = checkPaths(out(['SRC/a.ts', 'src/A.ts:3', 'src/a.tsx'], 'SRC/a.ts'), allowed);
    expect(r.output.risks).toEqual([]);
    expect(r.output.review_focus).toEqual([]);
    expect(r.droppedRefs).toBe(3 + 1);
  });

  it('two allowed paths that normalize to the same key are ambiguous: the ref is dropped and counted', () => {
    const ambiguous = new Set(['src/a.ts', './src/a.ts', 'src/ok.ts']);
    const r = checkPaths(out(['src/a.ts', './src/a.ts:4', 'src/ok.ts'], 'src/a.ts'), ambiguous);
    expect(r.output.risks[0]?.file_refs).toEqual(['src/ok.ts']);
    expect(r.output.review_focus).toEqual([]);
    expect(r.droppedRefs).toBe(2 + 1);
  });

  it('property: every stored path is byte-equal to an allowed entry, whatever the spelling', () => {
    const paths = ['src/a.ts', 'src/b/c.ts', 'README.md', 'x/y/z.test.ts'];
    const set = new Set(paths);
    const spell = [(p: string) => p, (p: string) => `./${p}`, (p: string) => ` ${p} `, (p: string) => p.replace(/\//g, '\\'), (p: string) => p.replace(/\//g, '//')];
    const refs = paths.flatMap((p) => spell.flatMap((f) => [f(p), `${f(p)}:5`, `${f(p)}:5-9`.trim()]));
    const r = checkPaths({ summary: 's', risks: refs.map((ref) => risk({ file_refs: [ref] })), review_focus: [] }, set);
    expect(r.droppedRefs).toBe(0);
    for (const x of r.output.risks) {
      const stored = (x.file_refs[0] ?? '').replace(/:\d+(-\d+)?$/, '');
      expect(set.has(stored)).toBe(true);
    }
  });
});

describe('capAndOrder', () => {
  it('9 items → 6; summary cut at 600; risks high→medium→low, stable', () => {
    const sev = ['low', 'medium', 'high', 'low', 'high', 'medium', 'high', 'low', 'medium'] as const;
    const output: BriefModelOutput = {
      summary: 'x'.repeat(900),
      risks: sev.map((severity, i) => risk({ title: `r${i}`, severity })),
      review_focus: Array.from({ length: 9 }, (_, i) => ({ file: `f${i}`, line: 1, reason: 'r' })),
    };
    const r = capAndOrder(output);
    expect(r.summary).toHaveLength(600);
    expect(r.risks.map((x) => x.title)).toEqual(['r2', 'r4', 'r6', 'r1', 'r5', 'r8']);
    expect(r.review_focus.map((x) => x.file)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4', 'f5']);
  });
});

describe('errors', () => {
  it('classifyBriefError: structured_output_invalid → brief_invalid_output', () => {
    expect(classifyBriefError({ code: 'structured_output_invalid' })).toBe('brief_invalid_output');
    expect(classifyBriefError({ name: 'ZodError' })).toBe('brief_invalid_output');
    expect(classifyBriefError({ code: 'config_error' })).toBe('llm_unavailable');
    expect(classifyBriefError({ name: 'ConfigError' })).toBe('llm_unavailable');
    expect(classifyBriefError({ name: 'TimeoutError' })).toBe('llm_failed');
    expect(classifyBriefError(new Error('boom'), { aborted: true })).toBe('llm_failed');
    expect(classifyBriefError(new Error('ECONNRESET'))).toBe('llm_failed');
  });

  it('toBriefError redacts secrets and keeps one line', () => {
    const e = toBriefError(new Error('bad key sk-abcdefghijklmnopqrstuvwxyz123456\nsecond line'));
    expect(e.code).toBe('llm_failed');
    expect(e.message).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
    expect(e.message).not.toContain('\n');
  });

  it('a post-call failure: saved-failure text, llm_failed, and the paid usage', () => {
    const usage = { tokensIn: 321, tokensOut: 45, costUsd: 0.004, reasoningTokens: 0 };
    const err = new BriefPostCallError(new Error('insert failed for sk-abcdefghijklmnopqrstuvwxyz123456\nline 2'), usage);
    const e = toBriefError(err);
    expect(e.code).toBe('llm_failed');
    expect(e.message).toMatch(/^The brief could not be saved: /);
    expect(e.message).not.toContain('The model call failed');
    expect(e.message).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
    expect(e.message).not.toContain('\n');
    expect(failedUsage(err)).toEqual(usage);
  });

  it('failedUsage: structured_output_invalid with usage → values; without → null; other errors → null', () => {
    const base = { code: 'structured_output_invalid' };
    expect(failedUsage({ ...base, tokensIn: 100, tokensOut: 20, costUsd: 0.01 })).toEqual({
      tokensIn: 100,
      tokensOut: 20,
      costUsd: 0.01,
    });
    expect(failedUsage({ ...base, tokensIn: 100, tokensOut: 20 })?.costUsd).toBeNull();
    expect(failedUsage(base)).toBeNull();
    expect(failedUsage({ code: 'other', tokensIn: 1, tokensOut: 1 })).toBeNull();
    expect(failedUsage(new Error('x'))).toBeNull();
    expect(failedUsage(null)).toBeNull();
  });
});

const gen: BriefGeneration = {
  output: { summary: 's', risks: [], review_focus: [] },
  intent: null,
  blastSummary: null,
  missing: ['intent'],
  trimmed: ['specs'],
  droppedRefs: 2,
  inputTokens: 900,
  provider: 'openai',
  model: 'gpt-x',
  attempts: 1,
  tokensIn: 900,
  tokensOut: 100,
  reasoningTokens: 12,
  costUsd: null,
  headSha: 'sha1',
  durationMs: 1234,
};

describe('DTO and log mapping', () => {
  it('toPrBrief uses the head_sha it is given; toBriefView stale when head moved', () => {
    const brief = toPrBrief(gen, '2026-12-06T00:00:00.000Z');
    expect(brief.head_sha).toBe('sha1');
    expect(brief.cost_usd).toBeNull();
    expect(parseStoredBrief(brief)).toEqual(brief);
    const view = (current: string, generating = false) =>
      toBriefView({ brief, generating, lastError: null, currentHeadSha: current });
    expect(view('sha1').stale).toBe(false);
    expect(view('sha2').stale).toBe(true);
    expect(view('sha1').status).toBe('ready');
    expect(view('sha1', true).status).toBe('generating');
    const none = toBriefView({ brief: null, generating: false, lastError: null, currentHeadSha: 'x' });
    expect([none.status, none.stale]).toEqual(['none', false]);
  });

  it('parseStoredBrief: a shape that fails the contract → null', () => {
    expect(parseStoredBrief({ summary: 1 })).toBeNull();
    expect(parseStoredBrief(null)).toBeNull();
  });

  it('toBriefLogRecord has every AC-20 field plus reasoning_tokens after tokens_out; cost and reasoning null stay null', () => {
    const base = {
      prId: 'pr1',
      provider: 'openai',
      model: 'gpt-x',
      attempts: 1,
      inputTokens: 900,
      trimmed: gen.trimmed,
      droppedRefs: 2,
      snappedLines: 0,
      missing: gen.missing,
      headSha: 'sha1',
      durationMs: 1234,
    };
    const rec = toBriefLogRecord({
      ...base,
      usage: { tokensIn: 900, tokensOut: 100, costUsd: null, reasoningTokens: 12 },
    });
    const keys = Object.keys(rec);
    expect(keys).toEqual([
      'pr_id', 'provider', 'model', 'attempts', 'tokens_in', 'tokens_out', 'reasoning_tokens', 'cost_usd',
      'input_tokens', 'trimmed', 'dropped_refs', 'snapped_lines', 'missing', 'head_sha', 'duration_ms',
    ]);
    expect(rec.snapped_lines).toBe(0);
    expect(rec.reasoning_tokens).toBe(12);
    expect(rec.cost_usd).toBeNull();
    const absent = toBriefLogRecord({ ...base, usage: { tokensIn: 1, tokensOut: 2, costUsd: 0.5 } });
    expect(absent.reasoning_tokens).toBeNull();
    expect(absent.cost_usd).toBe(0.5);
    const failed = toBriefLogRecord({
      ...base,
      usage: failedUsage({ code: 'structured_output_invalid', tokensIn: 50, tokensOut: 7 }),
    });
    expect([failed.tokens_in, failed.tokens_out, failed.cost_usd]).toEqual([50, 7, null]);
    const unknown = toBriefLogRecord({ ...base, usage: failedUsage(new Error('x')) });
    expect([unknown.tokens_in, unknown.tokens_out, unknown.cost_usd]).toEqual([null, null, null]);
    expect(JSON.stringify(rec)).not.toContain('untrusted');
  });
});

const hunk = (header: string): string => `${header}\n context\n+added line\n-removed line`;

describe('changedRanges (AC-44)', () => {
  it('one hunk → new-file range c..c+d-1', () => {
    expect(changedRanges(hunk('@@ -38,5 +40,19 @@ fn()'))).toEqual([[40, 58]]);
  });

  it('several hunks, in file order', () => {
    expect(changedRanges([hunk('@@ -1,2 +1,3 @@'), hunk('@@ -50,4 +120,12 @@')].join('\n'))).toEqual([
      [1, 3],
      [120, 131],
    ]);
  });

  it('merges overlapping and adjacent ranges, not ranges one line apart', () => {
    expect(changedRanges(['@@ -1 +1,5 @@', '@@ -9 +4,5 @@', '@@ -9 +9,2 @@', '@@ -9 +12,1 @@'].join('\n'))).toEqual([
      [1, 10],
      [12, 12],
    ]);
  });

  it('skips a deletion-only hunk (d = 0)', () => {
    expect(changedRanges(['@@ -10,3 +9,0 @@', '-a', '@@ -20,1 +30,2 @@'].join('\n'))).toEqual([[30, 31]]);
  });

  it('+c without ,d means one line', () => {
    expect(changedRanges('@@ -7 +7 @@\n-a\n+b')).toEqual([[7, 7]]);
  });

  it('null, undefined, empty and a patch with no header → []', () => {
    expect(changedRanges(null)).toEqual([]);
    expect(changedRanges(undefined)).toEqual([]);
    expect(changedRanges('')).toEqual([]);
    expect(changedRanges('Binary files differ')).toEqual([]);
  });

  it('reads only header lines: a body line that looks like a header is ignored', () => {
    expect(changedRanges('@@ -1,2 +1,2 @@\n+@@ -5,2 +900,9 @@ not a header\n x')).toEqual([[1, 2]]);
  });

  it('more than 8 ranges keeps the 8 largest, sorted by start', () => {
    // ten separated ranges; sizes 1..10 at starts 1, 100, 200, ...
    const patch = Array.from({ length: 10 }, (_, i) => `@@ -1 +${i * 100 + 1},${i + 1} @@`).join('\n');
    const ranges = changedRanges(patch);
    expect(ranges).toHaveLength(8);
    expect(ranges[0]).toEqual([201, 203]);
    expect(ranges[7]).toEqual([901, 910]);
    expect(ranges.map((r) => r[0])).toEqual([...ranges.map((r) => r[0])].sort((a, b) => a - b));
  });
});

describe('snapLinesToRanges (AC-44)', () => {
  const ranges = new Map<string, Array<[number, number]>>([
    ['src/a.ts', [[10, 20], [50, 60]]],
    ['src/none.ts', []],
  ]);
  const out = (over: Partial<BriefModelOutput>): BriefModelOutput => ({ summary: 's', risks: [], review_focus: [], ...over });
  const focus = (file: string, line: number) => ({ file, line, reason: 'r' });

  it('a line inside a range stays, boundaries included', () => {
    const r = snapLinesToRanges(out({ review_focus: [focus('src/a.ts', 10), focus('src/a.ts', 20), focus('src/a.ts', 55)] }), ranges);
    expect(r.output.review_focus.map((f) => f.line)).toEqual([10, 20, 55]);
    expect(r.snapped).toBe(0);
  });

  it('outside moves to the start of the nearest range: before first, between two, after last', () => {
    const r = snapLinesToRanges(
      out({ review_focus: [focus('src/a.ts', 1), focus('src/a.ts', 25), focus('src/a.ts', 49), focus('src/a.ts', 400)] }),
      ranges,
    );
    // 25 is 5 from 20 and 25 from 50 → 10; 49 is 1 from 50 → 50; 400 → 50
    expect(r.output.review_focus.map((f) => f.line)).toEqual([10, 10, 50, 50]);
    expect(r.snapped).toBe(4);
  });

  it('a blast-only path and a PR file with no ranges are untouched', () => {
    const r = snapLinesToRanges(
      out({ review_focus: [focus('src/caller.ts', 1), focus('src/none.ts', 1)], risks: [risk({ file_refs: ['src/caller.ts:1', 'src/none.ts:1-2'] })] }),
      ranges,
    );
    expect(r.output.review_focus.map((f) => f.line)).toEqual([1, 1]);
    expect(r.output.risks[0]?.file_refs).toEqual(['src/caller.ts:1', 'src/none.ts:1-2']);
    expect(r.snapped).toBe(0);
  });

  it('a risk ref outside moves its start; -end is dropped when it falls before the new start', () => {
    const r = snapLinesToRanges(
      out({ risks: [risk({ file_refs: ['src/a.ts:1-3', 'src/a.ts:30-70', 'src/a.ts:12-14', 'src/a.ts', 'src/a.ts:100'] })] }),
      ranges,
    );
    // 1-3 → 10 (end 3 < 10 dropped); 30-70 → nearest start 30 is 10 from 20, 20 from 50 → 10-70; inside stays; no line stays
    expect(r.output.risks[0]?.file_refs).toEqual(['src/a.ts:10', 'src/a.ts:10-70', 'src/a.ts:12-14', 'src/a.ts', 'src/a.ts:50']);
    expect(r.snapped).toBe(3);
  });

  it('does not change the input', () => {
    const input = out({ review_focus: [focus('src/a.ts', 1)] });
    snapLinesToRanges(input, ranges);
    expect(input.review_focus[0]?.line).toBe(1);
  });
});
