import { describe, it, expect } from 'vitest';
import { Octokit } from 'octokit';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { OctokitCiGitHub } from '../src/adapters/github/ci.js';

const REPO = { owner: 'acme', name: 'api' };
const BASE = 'https://api.github.com/repos/acme/api/pulls/7';

describe('CI target repository access', () => {
  it.each([403, 404])('maps GitHub %i to actionable client guidance', async (status) => {
    const requests: string[] = [];
    const client = new OctokitCiGitHub('test-token', new Octokit({
      retry: { enabled: false },
      request: { fetch: async (url: string) => {
        requests.push(url);
        return new Response(JSON.stringify({ message: 'Not Found', documentation_url: 'https://docs.github.com/rest/repos/repos#get-a-repository' }), {
          status, headers: { 'content-type': 'application/json' },
        });
      } },
    }));
    // Repository lookup and the install recheck both expose the typed 4xx guidance.
    const expected = {
      code: 'bad_request', statusCode: 400,
      message: "GitHub cannot find acme/api, or the DevDigest token has no access to it. Check the name and the token's repository access.",
    };
    // A denied target is a client problem, not an unclassified SDK exception.
    await expect(client.repository(REPO)).rejects.toMatchObject(expected);
    // Installation stops at the same boundary before creating a branch or commit.
    await expect(client.install(REPO, { files: [], agentId: 'agent' })).rejects.toMatchObject(expected);
    // No write endpoint is called after access is denied.
    expect(requests).toEqual(['https://api.github.com/repos/acme/api', 'https://api.github.com/repos/acme/api']);
  });

  it('preserves unrelated upstream errors', async () => {
    const client = new OctokitCiGitHub('test-token', new Octokit({
      retry: { enabled: false },
      request: { fetch: async () => new Response('{"message":"Unavailable"}', {
        status: 503, headers: { 'content-type': 'application/json' },
      }) },
    }));
    // A GitHub outage must not be mislabeled as a repository-access problem.
    await expect(client.repository(REPO)).rejects.toMatchObject({ status: 503 });
  });
});


const writeStages = [
  { method: 'POST', path: '/git/trees', existing: false },
  { method: 'POST', path: '/git/commits', existing: false },
  { method: 'POST', path: '/git/refs', existing: false },
  { method: 'PATCH', path: '/git/refs/heads/devdigest/ci', existing: true },
  { method: 'POST', path: '/pulls', existing: false },
];

function installationClient(stage: typeof writeStages[number], status: number) {
  const requests: string[] = [];
  const client = new OctokitCiGitHub('test-token', new Octokit({
    retry: { enabled: false },
    throttle: { enabled: false },
    request: { fetch: async (url: string, init?: RequestInit) => {
      const path = decodeURIComponent(new URL(url).pathname).replace('/repos/acme/api', '');
      const method = init?.method ?? 'GET';
      requests.push(`${method} ${path}`);
      if (method === stage.method && path === stage.path && status !== 200) {
        return new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), {
          status, headers: { 'content-type': 'application/json' },
        });
      }
      if (method !== 'GET') return json({ sha: 'new-sha', html_url: 'https://github.com/acme/api/pull/8', number: 8 });
      if (path === '') return json({ id: 1, full_name: 'acme/api', default_branch: 'main' });
      if (path === '/git/ref/heads/devdigest/ci' && !stage.existing) {
        return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
      }
      if (path.startsWith('/git/ref/')) return json({ object: { sha: 'parent' } });
      if (path === '/contents/.devdigest/installation.json') return json({ content: Buffer.from(JSON.stringify({ agent_id: 'agent', paths: [] })).toString('base64') });
      if (path === '/git/commits/parent') return json({ message: 'DevDigest CI: agent', tree: { sha: 'old-tree' } });
      if (path === '/git/trees/old-tree') return json({ tree: [], truncated: false });
      if (path === '/pulls') return json([]);
      throw new Error(`Unexpected request: ${method} ${path}`);
    } },
  }));
  return { client, requests };
}

const installation = { files: [{ path: '.devdigest/agents/agent.yaml', contents: 'name: agent' }], agentId: 'agent' };

describe.each(writeStages)('CI installation write $method $path', (stage) => {
  it.each([403, 404])('returns write-access guidance for %i and stops the install', async (status) => {
    const { client, requests } = installationClient(stage, status);
    // Every write denial, including inline blobs in createTree, reaches the caller as a typed client error.
    await expect(client.install(REPO, installation)).rejects.toMatchObject({
      code: 'bad_request', statusCode: 400,
      message: 'The DevDigest GitHub token cannot write to acme/api. Give it Contents, Pull requests and Workflows read and write access, or use Copy files as a zip.',
    });
    // No subsequent installation operation runs after the denied write.
    expect(requests.at(-1)).toBe(`${stage.method} ${stage.path}`);
  });

  it.each([422, 503])('preserves existing handling for unrelated %i errors', async (status) => {
    const { client } = installationClient(stage, status);
    const expected = stage.path.includes('/refs') || stage.path === '/pulls'
      ? { code: 'conflict', statusCode: 409 }
      : { status };
    // Validation failures and outages must not become permission guidance.
    await expect(client.install(REPO, installation)).rejects.toMatchObject(expected);
  });

  it('still completes an authorized installation', async () => {
    const { client } = installationClient(stage, 200);
    // New branches and managed-branch updates still return the installation PR.
    await expect(client.install(REPO, installation)).resolves.toEqual({ url: 'https://github.com/acme/api/pull/8', number: 8 });
  });
});

const PR = {
  number: 7,
  title: 't',
  user: { login: 'u' },
  head: { ref: 'h', sha: 'abc' },
  base: { ref: 'main' },
  additions: 1,
  deletions: 0,
  changed_files: 130,
  state: 'open',
  merged_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  body: null,
};

const file = (i: number) => ({ filename: `f${i}.ts`, additions: 1, deletions: 0, patch: '@@' });
const commit = (i: number) => ({
  sha: `s${i}`,
  commit: { message: `m${i}`, author: { name: 'a', date: '2026-01-01T00:00:00Z' } },
  author: null,
});

const comment = (i: number) => ({
  id: i + 1,
  path: 'a.ts',
  line: 1,
  original_line: 1,
  side: 'RIGHT',
  body: `c${i}`,
  user: { login: 'u' },
  created_at: '2026-01-01T00:00:00Z',
  html_url: `https://x/${i}`,
});

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** Serves `total` items in pages of 100 with a GitHub-style Link header. */
function listed(url: URL, total: number, make: (i: number) => unknown, failPage2: boolean): Response {
  const page = Number(url.searchParams.get('page') ?? '1');
  if (page === 2 && failPage2) {
    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }
  const items = Array.from({ length: total }, (_, i) => make(i)).slice((page - 1) * 100, page * 100);
  const hasNext = page * 100 < total;
  const next = new URL(url);
  next.searchParams.set('page', String(page + 1));
  return json(items, hasNext ? { link: `<${next.toString()}>; rel="next"` } : {});
}

function makeClient(opts: {
  files: number;
  commits?: number;
  comments?: number;
  failPage2?: boolean;
  timeoutMs?: number;
  /** Delay before every files page is answered; the fake ignores the abort signal on purpose. */
  filesDelayMs?: number;
}) {
  const requests: string[] = [];
  const fetchFake = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    requests.push(`${url.pathname}${url.search}`);
    if (url.pathname === new URL(BASE).pathname) return json(PR);
    if (url.pathname.endsWith('/files')) {
      if (opts.filesDelayMs) await new Promise((r) => setTimeout(r, opts.filesDelayMs));
      return listed(url, opts.files, file, opts.failPage2 ?? false);
    }
    if (url.pathname.endsWith('/comments')) return listed(url, opts.comments ?? 0, comment, opts.failPage2 ?? false);
    if (url.pathname.endsWith('/commits')) return listed(url, opts.commits ?? 1, commit, false);
    return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
  };
  const client = new OctokitGitHubClient('test-token', opts.timeoutMs);
  // The adapter builds its own Octokit from the token; swap in one over a fake HTTP layer.
  (client as unknown as { octokit: Octokit }).octokit = new Octokit({
    auth: 'test-token',
    request: { fetch: fetchFake },
  });
  return { client, requests };
}

describe('OctokitGitHubClient.getPullRequest paging', () => {
  it('reads every page of files, in order', async () => {
    const { client } = makeClient({ files: 130 });
    const pr = await client.getPullRequest(REPO, 7);
    expect(pr.files).toHaveLength(130);
    expect(pr.files.map((f) => f.path)).toEqual(Array.from({ length: 130 }, (_, i) => `f${i}.ts`));
  });

  it('reads every page of commits, in order', async () => {
    const { client } = makeClient({ files: 1, commits: 250 });
    const pr = await client.getPullRequest(REPO, 7);
    expect(pr.commits.map((c) => c.sha)).toEqual(Array.from({ length: 250 }, (_, i) => `s${i}`));
  });

  it('makes one files request when everything fits on one page', async () => {
    const { client, requests } = makeClient({ files: 40 });
    const pr = await client.getPullRequest(REPO, 7);
    expect(pr.files).toHaveLength(40);
    expect(requests.filter((r) => r.includes('/files'))).toHaveLength(1);
  });

  it('fails the call when page 2 fails, instead of returning a part', async () => {
    const { client } = makeClient({ files: 130, failPage2: true });
    await expect(client.getPullRequest(REPO, 7)).rejects.toMatchObject({ status: 404 });
  });
});

describe('OctokitGitHubClient.listReviewComments paging', () => {
  it('reads every page of comments, in order', async () => {
    const { client } = makeClient({ files: 1, comments: 130 });
    const comments = await client.listReviewComments(REPO, 7);
    expect(comments.map((c) => c.id)).toEqual(Array.from({ length: 130 }, (_, i) => i + 1));
  });

  it('fails the call when page 2 fails, instead of returning a part', async () => {
    const { client } = makeClient({ files: 1, comments: 130, failPage2: true });
    await expect(client.listReviewComments(REPO, 7)).rejects.toMatchObject({ status: 404 });
  });
});

describe('paged reads stop with the attempt', () => {
  it('requests no further page after the attempt timed out', async () => {
    const { client, requests } = makeClient({ files: 300, timeoutMs: 30, filesDelayMs: 120 });
    await expect(client.getPullRequest(REPO, 7)).rejects.toThrow(/timed out/);
    await new Promise((r) => setTimeout(r, 400));
    expect(requests.filter((r) => r.includes('/files'))).toHaveLength(1);
  });

  it('reads at most 10 pages of review comments', async () => {
    const { client, requests } = makeClient({ files: 1, comments: 1100 });
    const comments = await client.listReviewComments(REPO, 7);
    expect(comments).toHaveLength(1000);
    expect(comments[999]?.id).toBe(1000);
    expect(requests.filter((r) => r.includes('/comments'))).toHaveLength(10);
  });
});
