import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { RepoService } from '../src/modules/repos/service.js';
import type { Container } from '../src/platform/container.js';
import { hasGitHttpBackend, startGitHttpServer, type GitHttpServer } from './helpers/git-http-server.js';

/**
 * The GitHub token reaches git as a per-command HTTP header and never as part
 * of a URL: not in the URL git runs, not in a clone's `.git/config`, not in an
 * error. Every network path of the git adapter is covered (clone, clone of an
 * existing checkout, sync, PR head fetch), plus the clone job end to end.
 * Runs against a local `git http-backend`; nothing reaches GitHub.
 */

const TOKEN = 'github_pat_TEST1111111111111111111111_fake';
const OTHER_TOKEN = 'github_pat_TEST2222222222222222222222_fake';
const AUTH = `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`;
const REPO = { owner: 'o', name: 'r' };

const ENV_KEYS = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'] as const;

let root = '';
let work = '';
let server: GitHttpServer;
const savedEnv = new Map<string, string | undefined>();

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
}

/** Everything an error could leak through when it is logged or stored. */
function everythingIn(err: unknown): string {
  const e = err as Error;
  return [String(e), e.message, e.stack, JSON.stringify(e), inspect(e, { depth: 10 })].join('\n');
}

function expectNoSecret(text: string): void {
  expect(text).not.toContain(TOKEN);
  expect(text).not.toContain(OTHER_TOKEN);
  expect(text).not.toContain('x-access-token:');
  expect(text).not.toContain(AUTH.slice('Basic '.length));
  expect(text.toLowerCase()).not.toContain('extraheader');
}

/** `token: null` is a client with no token configured. */
function client(cloneDir: string, token: string | null = TOKEN): SimpleGitClient {
  return new SimpleGitClient(cloneDir, {
    token: async () => token ?? undefined,
    authBaseUrl: `${server.url}/`,
  });
}

async function freshCloneDir(name: string): Promise<string> {
  const dir = join(root, 'clones', name);
  await mkdir(dir, { recursive: true });
  return dir;
}

const backend = hasGitHttpBackend();

describe.skipIf(!backend)('git adapter keeps the GitHub token out of URLs, config and errors', () => {
  beforeAll(async () => {
    for (const k of ENV_KEYS) savedEnv.set(k, process.env[k]);
    root = await mkdtemp(join(tmpdir(), 'devdigest-git-auth-'));
    const gitconfig = join(root, 'gitconfig');
    await writeFile(gitconfig, '', { flag: 'wx' });
    // Isolate from the user's git config (credential helpers, insteadOf, ...).
    process.env.GIT_CONFIG_GLOBAL = gitconfig;
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    process.env.GIT_AUTHOR_NAME = 'test';
    process.env.GIT_AUTHOR_EMAIL = 'test@example.invalid';
    process.env.GIT_COMMITTER_NAME = 'test';
    process.env.GIT_COMMITTER_EMAIL = 'test@example.invalid';

    work = join(root, 'work');
    await mkdir(work);
    git(work, 'init', '-q', '-b', 'main');
    await writeFile(join(work, 'a.txt'), 'one\n');
    git(work, 'add', 'a.txt');
    git(work, 'commit', '-q', '-m', 'one');
    await mkdir(join(root, 'srv', 'o'), { recursive: true });
    git(root, 'clone', '-q', '--bare', work, join(root, 'srv', 'o', 'r.git'));
    git(join(root, 'srv', 'o', 'r.git'), 'update-ref', 'refs/pull/1/head', 'HEAD');
    server = await startGitHttpServer(join(root, 'srv'), AUTH);
  });

  afterAll(async () => {
    await server?.close();
    for (const [k, v] of savedEnv) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // Only the temp directory this file created.
    if (root.startsWith(join(tmpdir(), 'devdigest-git-auth-'))) {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('clone authenticates with a header and writes no credentials into .git/config', async () => {
    const dir = await freshCloneDir('clone');
    const before = server.authHeaders.length;
    const { path } = await client(dir).clone(REPO, `${server.url}/o/r.git`);

    expect(server.authHeaders.slice(before)).toContain(AUTH);
    expect(git(path, 'remote', 'get-url', 'origin')).toBe(`${server.url}/o/r.git`);
    expectNoSecret(await readFile(join(path, '.git', 'config'), 'utf8'));
  });

  it('a failed clone throws an error that carries no token, even for a credentialed URL', async () => {
    const dir = await freshCloneDir('fail');
    const credentialed = `${server.url.replace('http://', `http://x-access-token:${OTHER_TOKEN}@`)}/o/r.git`;
    const err = await client(dir, null)
      .clone(REPO, credentialed)
      .then(() => null, (e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/403|unable to access/);
    expectNoSecret(everythingIn(err));
  });

  it('sync fetches with the header and strips a token left in the remote URL by an old clone', async () => {
    const dir = await freshCloneDir('sync');
    const { path } = await client(dir).clone(REPO, `${server.url}/o/r.git`);
    // What a clone made by the old code looks like.
    git(path, 'remote', 'set-url', 'origin', `${server.url.replace('http://', `http://x-access-token:${TOKEN}@`)}/o/r.git`);

    await writeFile(join(work, 'a.txt'), 'two\n');
    git(work, 'commit', '-q', '-am', 'two');
    git(work, 'push', '-q', join(root, 'srv', 'o', 'r.git'), 'main');
    const expected = git(work, 'rev-parse', 'HEAD');

    const before = server.authHeaders.length;
    const { head } = await client(dir).sync(REPO, 'main');

    expect(head).toBe(expected);
    expect(server.authHeaders.slice(before)).toContain(AUTH);
    expect(git(path, 'remote', 'get-url', 'origin')).toBe(`${server.url}/o/r.git`);
    expectNoSecret(await readFile(join(path, '.git', 'config'), 'utf8'));
  });

  it('clone of an existing checkout strips a token from the remote URL before it fetches', async () => {
    const dir = await freshCloneDir('reclone');
    const { path } = await client(dir).clone(REPO, `${server.url}/o/r.git`);
    git(path, 'remote', 'set-url', 'origin', `${server.url.replace('http://', `http://x-access-token:${TOKEN}@`)}/o/r.git`);

    await client(dir).clone(REPO, `${server.url}/o/r.git`);

    expect(git(path, 'remote', 'get-url', 'origin')).toBe(`${server.url}/o/r.git`);
    expectNoSecret(await readFile(join(path, '.git', 'config'), 'utf8'));
  });

  it('fetchPullHead authenticates with the header', async () => {
    const dir = await freshCloneDir('pull');
    const { path } = await client(dir).clone(REPO, `${server.url}/o/r.git`);
    const before = server.authHeaders.length;

    await client(dir).fetchPullHead(REPO, 1);

    expect(server.authHeaders.slice(before)).toContain(AUTH);
    expect(git(path, 'rev-parse', 'pr-1')).toMatch(/^[0-9a-f]{40}$/);
  });

  it('the header is scoped to the GitHub base URL and never sent to another host', async () => {
    const dir = await freshCloneDir('scope');
    const before = server.authHeaders.length;
    const err = await new SimpleGitClient(dir, { token: async () => TOKEN })
      .clone(REPO, `${server.url}/o/r.git`)
      .then(() => null, (e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    expect(server.authHeaders.length).toBeGreaterThan(before);
    expect(server.authHeaders.slice(before).every((h) => h === undefined)).toBe(true);
  });

  it('a failing clone job (RepoService) hands git no credentialed URL and leaks no token', async () => {
    // Route https://github.com/ to the local server, so the job stays offline
    // as long as it hands git the plain URL.
    const routed = join(root, 'gitconfig-routed');
    await writeFile(routed, `[url "${server.url}/"]\n\tinsteadOf = https://github.com/\n`, { flag: 'wx' });
    process.env.GIT_CONFIG_GLOBAL = routed;
    try {
      const dir = await freshCloneDir('job');
      const container = {
        reposRepo: {},
        secrets: { get: async () => OTHER_TOKEN },
        git: new SimpleGitClient(dir, { token: async () => OTHER_TOKEN }),
      } as unknown as Container;
      const before = server.authHeaders.length;

      const err = await new RepoService(container)
        .runCloneJob({ repoId: 'r1', owner: 'o', name: 'private', url: 'https://github.com/o/private.git' })
        .then(() => null, (e: unknown) => e);

      expect(err).toBeInstanceOf(Error);
      // The request reached the local server: git got the plain github.com URL.
      expect(server.authHeaders.length).toBeGreaterThan(before);
      expectNoSecret(everythingIn(err));
    } finally {
      process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig');
    }
  });
});
