import { describe, it, expect } from 'vitest';
import {
  classifyGitError,
  classifyGitHubError,
  isAccessCode,
  pickAccessProblem,
} from '../src/modules/_shared/repo-access.js';
import { cloneStatusOf, shouldRetryCloneOnAccess, toRepoDto } from '../src/modules/repos/helpers.js';
import type { RepoRecord } from '../src/modules/repos/types.js';

// Fake tokens only: the shapes of a fine-grained and a classic PAT.
const FINE_GRAINED = 'github_pat_TEST4444444444444444444444_fake';
const CLASSIC = 'ghp_TEST1111111111111111111111111111fake';

const GIT_403 =
  "remote: Write access to repository not granted.\nfatal: unable to access 'https://github.com/acme/private.git/': The requested URL returned error: 403";

describe('classifyGitError', () => {
  it.each([
    [GIT_403, 'no_access'],
    ["remote: Permission to acme/private.git denied to someone.", 'no_access'],
    ["fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 401", 'auth_failed'],
    ["remote: Invalid username or password.\nfatal: Authentication failed for 'https://github.com/a/b.git/'", 'auth_failed'],
    ["fatal: could not read Username for 'https://github.com': terminal prompts disabled", 'auth_failed'],
    ["remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found", 'not_found'],
    ["fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 404", 'not_found'],
    ["fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com", 'network'],
    ['fatal: unable to access: Failed to connect to github.com port 443', 'network'],
    ['Operation timed out after 120000ms', 'network'],
    ["fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 502", 'network'],
    ['fatal: destination path already exists and is not an empty directory', 'unknown'],
    ['', 'unknown'],
    [null, 'unknown'],
  ] as const)('classifies %j as %s', (text, code) => {
    expect(classifyGitError(text)).toBe(code);
  });
});

function httpError(status: number | undefined, message = 'GitHub error', code?: string) {
  return Object.assign(new Error(message), { status, code });
}

describe('classifyGitHubError', () => {
  it.each([
    [httpError(401, 'Bad credentials'), 'auth_failed'],
    [httpError(403, 'Resource not accessible by personal access token'), 'no_access'],
    [httpError(403, 'API rate limit exceeded for user'), 'unknown'],
    [httpError(404, 'Not Found'), 'not_found'],
    [httpError(500, 'fetch failed'), 'network'],
    [httpError(503), 'network'],
    [httpError(undefined, 'getaddrinfo ENOTFOUND api.github.com', 'ENOTFOUND'), 'network'],
    [httpError(undefined, 'Operation timed out after 30000ms'), 'network'],
    [httpError(422, 'Validation failed'), 'unknown'],
    ['a string, not an error', 'unknown'],
  ] as const)('classifies %s as %s', (err, code) => {
    expect(classifyGitHubError(err)).toBe(code);
  });
});

describe('isAccessCode', () => {
  it('names the codes that say the token cannot reach the repo, not passing failures', () => {
    expect((['no_access', 'not_found', 'auth_failed'] as const).every(isAccessCode)).toBe(true);
    expect(isAccessCode('network')).toBe(false);
    expect(isAccessCode('unknown')).toBe(false);
  });
});

describe('pickAccessProblem', () => {
  const at = (iso: string) => iso;
  it('returns null when neither source has a problem', () => {
    expect(pickAccessProblem(null, null)).toBeNull();
  });

  it('prefers the more specific code over the newer one', () => {
    const clone = { code: 'no_access', source: 'clone', at: at('2026-11-28T10:00:00.000Z') } as const;
    const sync = { code: 'not_found', source: 'pr_sync', at: at('2026-11-28T10:05:00.000Z') } as const;
    expect(pickAccessProblem(clone, sync)).toEqual(clone);
    expect(pickAccessProblem(sync, clone)).toEqual(clone);
  });

  it('takes the newer one on a tie', () => {
    const older = { code: 'network', source: 'clone', at: at('2026-11-28T10:00:00.000Z') } as const;
    const newer = { code: 'network', source: 'pr_sync', at: at('2026-11-28T11:00:00.000Z') } as const;
    expect(pickAccessProblem(older, newer)).toEqual(newer);
  });
});

const REPO: RepoRecord = {
  id: 'repo-1',
  workspaceId: 'ws-1',
  owner: 'acme',
  name: 'private',
  fullName: 'acme/private',
  defaultBranch: 'main',
  clonePath: null,
  lastPolledAt: null,
  createdBy: null,
  syncProblem: null,
  syncProblemAt: null,
};

const FINISHED = new Date('2026-11-28T10:00:00.000Z');

describe('cloneStatusOf', () => {
  it.each([
    ['queued', 'pending'],
    ['running', 'cloning'],
    ['done', 'ready'],
    ['failed', 'failed'],
  ] as const)('maps a %s clone job to %s', (status, expected) => {
    expect(cloneStatusOf({ status, error: null, at: FINISHED }, null)).toBe(expected);
  });

  it('is ready without a job when a clone exists, none otherwise', () => {
    expect(cloneStatusOf(undefined, '/clones/acme/private')).toBe('ready');
    expect(cloneStatusOf(undefined, null)).toBe('none');
  });
});

describe('toRepoDto access state', () => {
  it('reports a failed clone as a code and a time, never the git output', () => {
    const error = `${GIT_403}\nhttps://x-access-token:${FINE_GRAINED}@github.com ${CLASSIC}`;
    const dto = toRepoDto(REPO, { status: 'failed', error, at: FINISHED });

    expect(dto.clone_status).toBe('failed');
    expect(dto.access_problem).toEqual({
      code: 'no_access',
      source: 'clone',
      at: '2026-11-28T10:00:00.000Z',
    });
    const wire = JSON.stringify(dto);
    expect(wire).not.toContain(FINE_GRAINED);
    expect(wire).not.toContain(CLASSIC);
    expect(wire).not.toContain('x-access-token');
    expect(wire).not.toContain('Write access');
  });

  it('reports a stored PR-sync problem', () => {
    const dto = toRepoDto(
      { ...REPO, clonePath: '/clones/acme/private', syncProblem: 'auth_failed', syncProblemAt: FINISHED },
      { status: 'done', error: null, at: FINISHED },
    );
    expect(dto.clone_status).toBe('ready');
    expect(dto.access_problem).toEqual({
      code: 'auth_failed',
      source: 'pr_sync',
      at: '2026-11-28T10:00:00.000Z',
    });
  });

  it('has no problem while a new clone runs and none when the repo is fine', () => {
    expect(toRepoDto(REPO, { status: 'running', error: null, at: FINISHED }).access_problem).toBeNull();
    expect(
      toRepoDto({ ...REPO, clonePath: '/c' }, { status: 'done', error: null, at: FINISHED }),
    ).toMatchObject({ clone_status: 'ready', access_problem: null });
  });
});

describe('shouldRetryCloneOnAccess (spec 005, rule 12)', () => {
  const AT = new Date('2026-11-28T10:00:00.000Z');
  const failed = (error: string, trigger: string | null = null) =>
    ({ status: 'failed', error, at: AT, trigger }) as const;
  const NO_CLONE = { clonePath: null };

  it.each([
    ['no_access', GIT_403],
    ['not_found', 'remote: Repository not found.'],
    ['auth_failed', "fatal: Authentication failed for 'https://github.com/a/b.git/'"],
  ])('retries a %s clone failure of a repo with no clone', (_code, error) => {
    expect(shouldRetryCloneOnAccess(NO_CLONE, failed(error))).toBe(true);
  });

  it('does not retry a network or unknown failure', () => {
    expect(shouldRetryCloneOnAccess(NO_CLONE, failed('Could not resolve host: github.com'))).toBe(false);
    expect(shouldRetryCloneOnAccess(NO_CLONE, failed('fatal: something else'))).toBe(false);
  });

  it('does not retry a failure that was itself the automatic retry', () => {
    expect(shouldRetryCloneOnAccess(NO_CLONE, failed(GIT_403, 'access_restored'))).toBe(false);
  });

  it('does not retry a repo that has a clone, a job in flight, or no job', () => {
    expect(shouldRetryCloneOnAccess({ clonePath: '/clones/acme/x' }, failed(GIT_403))).toBe(false);
    for (const status of ['queued', 'running', 'done'] as const) {
      expect(shouldRetryCloneOnAccess(NO_CLONE, { status, error: null, at: AT, trigger: null })).toBe(
        false,
      );
    }
    expect(shouldRetryCloneOnAccess(NO_CLONE, undefined)).toBe(false);
  });
});
