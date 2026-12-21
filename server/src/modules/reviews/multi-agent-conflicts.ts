import type { AgentColumn, Conflict, ConflictTake, FindingRecord } from '@devdigest/shared';

const rank = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };
const strongestFirst = (a: FindingRecord, b: FindingRecord) => rank[b.severity] - rank[a.severity] || a.id.localeCompare(b.id);

export function findingsMatch(a: FindingRecord, b: FindingRecord): boolean {
  if (a.file !== b.file || a.start_line > b.end_line || b.start_line > a.end_line) return false;
  const left = new Set(a.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const right = new Set(b.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  if (!left.size || !right.size) return false;
  const overlap = [...left].filter((token) => right.has(token)).length;
  return overlap / (left.size + right.size - overlap) >= 0.5;
}

function takeFor(column: AgentColumn, ids: Set<string>): ConflictTake {
  const matches = column.findings.filter((finding) => ids.has(finding.id)).sort(strongestFirst);
  let verdict: ConflictTake['verdict'] = column.status === 'done' ? 'unavailable' : column.status ?? 'unavailable';
  if (column.status === 'done') verdict = column.review_id ? matches[0]?.severity ?? 'ignored' : 'unavailable';
  return { agent_id: column.agent_id, run_id: column.run_id, persona: column.agent_name,
    verdict, note: matches[0]?.title ?? '', finding_ids: matches.map((finding) => finding.id) };
}

/** Connected components preserve transitive matches and every original ID. */
export function computeConflicts(columns: AgentColumn[]): Conflict[] {
  const remaining = columns.flatMap((column) => column.findings).sort((a, b) => a.id.localeCompare(b.id));
  const groups: Conflict[] = [];
  while (remaining.length) {
    const first = remaining.shift();
    if (!first) break;
    const members = [first];
    for (let cursor = 0; cursor < members.length; cursor++) {
      const member = members[cursor];
      if (!member) continue;
      for (let i = remaining.length - 1; i >= 0; i--) {
        const candidate = remaining[i];
        if (candidate && findingsMatch(member, candidate)) {
          members.push(candidate);
          remaining.splice(i, 1);
        }
      }
    }
    const findingIds = members.map((finding) => finding.id).sort();
    const takes = columns.map((column) => takeFor(column, new Set(findingIds)))
      .sort((a, b) => a.run_id.localeCompare(b.run_id));
    const comparable = takes.filter((take) => take.verdict === 'ignored' || take.verdict in rank);
    groups.push({ file: first.file, line: Math.min(...members.map((finding) => finding.start_line)),
      title: members.sort(strongestFirst)[0]?.title ?? first.title, finding_ids: findingIds, takes,
      is_conflict: comparable.length >= 2 && new Set(comparable.map((take) => take.verdict)).size > 1 });
  }
  return groups.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || (a.finding_ids[0] ?? '').localeCompare(b.finding_ids[0] ?? ''));
}

export function multiRunTotals(columns: AgentColumn[]) {
  const durations = columns.map((column) => column.duration_ms);
  const costs = columns.map((column) => column.cost_usd);
  return {
    total_duration_ms: durations.length && durations.every((n): n is number => n !== null) ? Math.max(...durations) : null,
    total_cost_usd: costs.length && costs.every((n): n is number => n !== null) ? costs.reduce((sum, n) => sum + n, 0) : null,
  };
}
