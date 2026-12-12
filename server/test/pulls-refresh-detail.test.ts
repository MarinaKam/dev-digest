/**
 * PullsService.refreshDetail — GitHub first (rewrites pr_files/pr_commits,
 * `refreshed: true`), stored detail when GitHub cannot be reached
 * (`refreshed: false`). `detail()` delegates and returns only the detail.
 */
import { describe, it, expect, vi } from 'vitest';
import { PullsService } from '../src/modules/pulls/service.js';
import type { Container } from '../src/platform/container.js';

const pull = {
  id: 'pr-1',
  repoId: 'repo-1',
  number: 7,
  title: 'T',
  author: 'a',
  branch: 'feat',
  base: 'main',
  headSha: 'abc',
  status: 'open',
  body: 'stored body',
  additions: 1,
  deletions: 0,
  filesCount: 1,
  openedAt: null,
  updatedAt: null,
  lastReviewedSha: null,
};

const ghDetail = {
  id: 'gh-id',
  number: 7,
  title: 'T',
  author: 'a',
  branch: 'feat',
  base: 'main',
  head_sha: 'abc',
  additions: 3,
  deletions: 1,
  files_count: 1,
  opened_at: null,
  updated_at: null,
  status: 'open',
  body: 'fresh body',
  files: [{ path: 'src/a.ts', additions: 3, deletions: 1, patch: '@@' }],
  commits: [{ sha: 's1', message: 'm', author: 'a', committed_at: null }],
};

function build(github: () => Promise<unknown>) {
  const replaceDetail = vi.fn(async () => undefined);
  const getFiles = vi.fn(async () => [
    { path: 'stored.ts', additions: 2, deletions: 0, patch: null },
  ]);
  const getCommits = vi.fn(async () => []);
  const container = {
    github,
    pullsRepo: { getById: async () => pull, replaceDetail, getFiles, getCommits },
    reposRepo: { getById: async () => ({ id: 'repo-1', owner: 'acme', name: 'api' }) },
  } as unknown as Container;
  return { service: new PullsService(container), replaceDetail, getFiles };
}

describe('PullsService.refreshDetail', () => {
  it('GitHub ok: refreshed true and replaceDetail writes the files', async () => {
    const getPullRequest = vi.fn(async () => ghDetail);
    const { service, replaceDetail } = build(async () => ({ getPullRequest }));
    const out = await service.refreshDetail('ws', 'pr-1');
    expect(out.refreshed).toBe(true);
    expect(out.detail.id).toBe('pr-1');
    expect(out.detail.body).toBe('fresh body');
    expect(replaceDetail).toHaveBeenCalledTimes(1);
    expect(replaceDetail).toHaveBeenCalledWith(
      'pr-1',
      expect.objectContaining({ files: [expect.objectContaining({ path: 'src/a.ts' })] }),
    );
  });

  it('github() throws: refreshed false and the stored files are served', async () => {
    const { service, replaceDetail, getFiles } = build(async () => {
      throw new Error('no token');
    });
    const out = await service.refreshDetail('ws', 'pr-1');
    expect(out.refreshed).toBe(false);
    expect(out.detail.files.map((f) => f.path)).toEqual(['stored.ts']);
    expect(getFiles).toHaveBeenCalledWith('pr-1');
    expect(replaceDetail).not.toHaveBeenCalled();
  });

  it('detail() returns only the detail', async () => {
    const { service } = build(async () => ({ getPullRequest: async () => ghDetail }));
    const detail = await service.detail('ws', 'pr-1');
    expect(detail.body).toBe('fresh body');
    expect('refreshed' in detail).toBe(false);
  });
});
