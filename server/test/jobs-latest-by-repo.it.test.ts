import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { JobsRepository } from '../src/platform/repository/jobs.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const at = (iso: string) => new Date(iso);

/** `JobsRepository.latestByRepo`: one row per repo, the newest job of the kind. */
d('JobsRepository.latestByRepo', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let otherWorkspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    const [ws, other] = await pg.handle.db
      .insert(t.workspaces)
      .values([{ name: 'jobs-latest' }, { name: 'jobs-latest-other' }])
      .returning({ id: t.workspaces.id });
    if (!ws || !other) throw new Error('workspace insert returned no row');
    workspaceId = ws.id;
    otherWorkspaceId = other.id;

    await pg.handle.db.insert(t.jobs).values([
      // repo-a: three clone jobs, the 2020-01-03 one is the latest.
      job(workspaceId, 'clone', 'repo-a', '2020-01-01T00:00:00Z', 'done'),
      job(workspaceId, 'clone', 'repo-a', '2020-01-03T00:00:00Z', 'failed', 'a latest'),
      job(workspaceId, 'clone', 'repo-a', '2020-01-02T00:00:00Z', 'done'),
      // repo-b: two clone jobs, the 2020-02-02 one is the latest.
      job(workspaceId, 'clone', 'repo-b', '2020-02-02T00:00:00Z', 'queued', 'b latest'),
      job(workspaceId, 'clone', 'repo-b', '2020-02-01T00:00:00Z', 'failed', 'b old'),
      // Newer jobs that must not win: another kind, another workspace, no repoId.
      job(workspaceId, 'index', 'repo-a', '2021-01-01T00:00:00Z', 'failed', 'other kind'),
      job(otherWorkspaceId, 'clone', 'repo-b', '2021-01-01T00:00:00Z', 'failed', 'other ws'),
      { workspaceId, kind: 'clone', payload: {}, scheduledAt: at('2021-01-01T00:00:00Z') },
    ]);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('returns the latest job of the kind for each repo of the workspace', async () => {
    const rows = await new JobsRepository(pg.handle.db).latestByRepo(workspaceId, 'clone');
    const byRepo = [...rows].sort((x, y) => x.repoId.localeCompare(y.repoId));

    expect(byRepo).toEqual([
      expect.objectContaining({ repoId: 'repo-a', status: 'failed', error: 'a latest' }),
      expect.objectContaining({ repoId: 'repo-b', status: 'queued', error: 'b latest' }),
    ]);
    expect(byRepo[1]?.at).toEqual(at('2020-02-02T00:00:00Z'));
  });

  it('has an index that serves the query in its sort order', async () => {
    // The shape of the repository's query, explained with sequential scans off (the table is tiny).
    const plan = await pg.handle.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL enable_seqscan = off`);
      return tx.execute(sql`
        EXPLAIN SELECT DISTINCT ON (payload->>'repoId') id FROM jobs
        WHERE workspace_id = ${workspaceId} AND kind = 'clone'
        ORDER BY payload->>'repoId', scheduled_at DESC NULLS LAST, id DESC`);
    });
    const text = (plan as unknown as Array<Record<string, string>>)
      .map((row) => row['QUERY PLAN'])
      .join('\n');

    expect(text).toContain('Index Scan using jobs_ws_kind_repo_scheduled_idx');
    // The index hands rows over already ordered by repo and time; only the id tie-break is sorted.
    expect(text).toMatch(/Presorted Key: .*repoId.*, scheduled_at$/m);
  });
});

function job(
  workspaceId: string,
  kind: string,
  repoId: string,
  scheduledAt: string,
  status: 'queued' | 'running' | 'done' | 'failed',
  error: string | null = null,
) {
  return { workspaceId, kind, payload: { repoId }, scheduledAt: at(scheduledAt), status, error };
}
