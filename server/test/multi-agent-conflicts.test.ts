import { describe, expect, it } from 'vitest';
import { MultiAgentRunRequest } from '@devdigest/shared';
import type { AgentColumn, FindingRecord } from '@devdigest/shared';
import { computeConflicts, findingsMatch, multiRunTotals } from '../src/modules/reviews/multi-agent-conflicts.js';

function finding(id: string, patch: Partial<FindingRecord> = {}): FindingRecord {
  return { id, review_id: `review-${id}`, severity: 'WARNING', category: 'bug', title: 'Alpha beta gamma',
    file: 'a.ts', start_line: 10, end_line: 12, confidence: 0.8, rationale: 'Evidence',
    accepted_at: null, dismissed_at: null, ...patch };
}
function column(id: string, findings: FindingRecord[], patch: Partial<AgentColumn> = {}): AgentColumn {
  return { run_id: id, agent_id: id, agent_name: id, provider: null, model: null, status: 'done',
    review_id: `review-${id}`, error: null, verdict: null, score: null, summary: null,
    duration_ms: 20, cost_usd: 0, findings, ...patch };
}

describe('multi-agent comparison semantics', () => {
  it('rejects duplicate identities even when UUID spellings differ', () => {
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    for (const ids of [[], [id, id], [id, id.toUpperCase()], ['not-a-uuid']]) {
      // Malformed or repeated identities must be refused before persistence or paid work.
      expect(MultiAgentRunRequest.safeParse({ agent_ids: ids }).success).toBe(false);
    }
    // One UUID has one canonical representation for downstream selection.
    expect(MultiAgentRunRequest.parse({ agent_ids: [id.toUpperCase()] }).agent_ids).toEqual([id]);
  });
  it('requires inclusive overlap, same file and nonempty token Jaccard >= 0.5', () => {
    const original = finding('a');
    // Touching ranges and exactly 0.5 similarity match, ignoring case and duplicate tokens.
    expect(findingsMatch(original, finding('b', { start_line: 12, title: 'ALPHA, beta delta beta!' }))).toBe(true);
    for (const patch of [{ start_line: 13, end_line: 14 }, { file: 'b.ts' }, { title: 'beta delta' }, { title: '!!!' }]) {
      // Each independent mismatch keeps the originals separate.
      expect(findingsMatch(original, finding('b', patch))).toBe(false);
    }
  });
  it('keeps transitive originals and produces stable groups under permutations', () => {
    const a = finding('a', { title: 'alpha beta', severity: 'CRITICAL' });
    const b = finding('b', { title: 'alpha beta gamma' });
    const c = finding('c', { title: 'beta gamma' });
    const expected = computeConflicts([column('one', [a, b, c])]);
    // A-C need not match directly; their bridge is intentional.
    expect(expected.map((group) => group.finding_ids)).toEqual([['a', 'b', 'c']]);
    for (const permutation of [[c, b, a], [b, a, c], [b, c, a]]) {
      // Ordering and representative choice cannot depend on incoming finding order.
      expect(computeConflicts([column('one', permutation)])).toEqual(expected);
    }
  });
  it('does not count incomplete/deleted outcomes as negative findings', () => {
    const columns = [column('flag', [finding('a')], { agent_id: null }),
      column('empty', [], { agent_id: null }), column('missing', [], { review_id: null }),
      column('failed', [], { status: 'failed' }), column('running', [], { status: 'running' }), column('cancelled', [], { status: 'cancelled' })];
    const groups = computeConflicts(columns);
    // Deleted agents retain distinct run attribution; only the completed empty review disagrees.
    expect(groups[0]?.takes.map((take) => [take.run_id, take.verdict])).toEqual([
      ['cancelled', 'cancelled'], ['empty', 'ignored'], ['failed', 'failed'], ['flag', 'WARNING'], ['missing', 'unavailable'], ['running', 'running'],
    ]);
    // Permuting participant inputs cannot change attribution or grouped output.
    expect(computeConflicts([...columns].reverse())).toEqual(groups);
    // A real completed negative take creates a conflict.
    expect(groups[0]?.is_conflict).toBe(true);
    // Removing that participant removes the conflict, despite every unavailable sibling.
    expect(computeConflicts(columns.filter((item) => item.run_id !== 'empty'))[0]?.is_conflict).toBe(false);
  });
  it('compares strongest severity without losing other originals', () => {
    const groups = computeConflicts([column('one', [finding('a'), finding('b', { severity: 'CRITICAL' })]), column('two', [finding('c')])]);
    // The compact take picks critical but keeps both original IDs for actions.
    expect(groups[0]?.takes[0]).toMatchObject({ verdict: 'CRITICAL', finding_ids: ['b', 'a'] });
    // Divergent completed severities are a conflict.
    expect(groups[0]?.is_conflict).toBe(true);
  });
  it('distinguishes unknown, empty and free totals', () => {
    // No retained children supplies no accounting evidence.
    expect(multiRunTotals([])).toEqual({ total_duration_ms: null, total_cost_usd: null });
    // Free runs remain known zero; duration is maximum, not sum.
    expect(multiRunTotals([column('a', []), column('b', [], { duration_ms: 30 })])).toEqual({ total_duration_ms: 30, total_cost_usd: 0 });
    // A missing metric does not become a deceptively complete subtotal.
    expect(multiRunTotals([column('a', []), column('b', [], { duration_ms: null, cost_usd: null })])).toEqual({ total_duration_ms: null, total_cost_usd: null });
  });
});
