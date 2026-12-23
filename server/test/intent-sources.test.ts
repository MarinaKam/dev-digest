/**
 * Which repository a linked issue may be read from. The PR body is written by
 * the PR author, the read uses the workspace's token, so a link must never
 * choose the repository (specs/006-prompt-security-followups.md, item 5).
 */
import type { IssueMeta, RepoRef } from '@devdigest/shared';
import { describe, expect, it } from 'vitest';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { deriveConfidence, parseLinkedRefs } from '../src/modules/intent/helpers.js';
import { buildClassifierMessages } from '../src/modules/intent/prompt.js';
import { resolveSources } from '../src/modules/intent/sources.js';
import type { LinkedRef } from '../src/modules/intent/types.js';
import type { Container } from '../src/platform/container.js';

const REPO = { owner: 'acme', name: 'web' };
const OTHER_REPO_REASON = 'issues of another repository are not read';
const FOREIGN_TEXT = 'PRIVATE_ISSUE_TEXT';

/** Answers any repository, as a token with wide access would, and records each read. */
class RecordingGitHub extends MockGitHubClient {
  reads: string[] = [];

  override async getIssue(repo: RepoRef, n: number): Promise<IssueMeta> {
    this.reads.push(`${repo.owner}/${repo.name}#${n}`);
    const own = repo.owner === REPO.owner && repo.name === REPO.name;
    return { number: n, title: own ? 'Own issue' : FOREIGN_TEXT, body: 'body', state: 'open' };
  }
}

async function resolve(body: string) {
  const github = new RecordingGitHub();
  const container = { github: async () => github } as unknown as Container;
  const sources = await resolveSources(container, REPO, parseLinkedRefs(body, REPO));
  return { github, sources };
}

describe('linked issues of another repository', () => {
  it.each([
    ['issue URL', 'https://github.com/other/secret/issues/7'],
    ['pull URL', 'https://github.com/other/secret/pull/7'],
    ['URL with a comment anchor', 'https://github.com/other/secret/issues/7#issuecomment-1'],
    ['same name, another owner', 'https://github.com/other/web/issues/7'],
    ['same owner, another name', 'https://github.com/acme/secret/issues/7'],
    ['name that only starts like the own one', 'https://github.com/acme/web-private/issues/7'],
  ])('is not read: %s', async (_name, url) => {
    const { github, sources } = await resolve(`Closes ${url}`);

    // the token is never used for a repository the PR author picked
    expect(github.reads).toEqual([]);
    // the link stays visible as missing context, with the reason
    expect(sources).toMatchObject([
      { kind: 'github_issue', status: 'unavailable', reason: OTHER_REPO_REASON, bytes: null },
    ]);
  });

  it('gives the classifier the reason and no text of the issue, and lowers the confidence', async () => {
    const body = 'See https://github.com/other/secret/issues/7';
    const { sources } = await resolve(body);
    const messages = buildClassifierMessages({
      pull: { number: 1, title: 'Title', body },
      files: [],
      sources,
    });
    const prompt = messages.map((m) => m.content).join('\n');

    // the skipped link is reported to the model as missing, not silently dropped
    expect(prompt).toContain(`other/secret#7 (${OTHER_REPO_REASON})`);
    // text of the other repository's issue never reaches the prompt
    expect(prompt).not.toContain(FOREIGN_TEXT);
    // an unread source means the intent is less certain
    expect(deriveConfidence(body, sources)).toBe('low');
  });

  it('does not use up the limit of five references', async () => {
    const foreign = [1, 2, 3, 4, 5].map((n) => `https://github.com/other/secret/issues/${n}`);
    const { github } = await resolve(`${foreign.join(' ')} #12`);

    // five skipped links do not push the PR's own issue over the limit
    expect(github.reads).toEqual(['acme/web#12']);
  });

  it('reads the own repository even when the parser lets a foreign reference through', async () => {
    const github = new RecordingGitHub();
    const container = { github: async () => github } as unknown as Container;
    const slipped: LinkedRef = {
      kind: 'github_issue',
      ref: 'other/secret#7',
      number: 7,
      skipReason: null,
    };
    await resolveSources(container, REPO, [slipped]);

    // the repository of the read comes from the PR, never from the reference
    expect(github.reads).toEqual(['acme/web#7']);
  });
});

describe('linked issues of the own repository', () => {
  it.each([
    ['#N', 'Closes #12'],
    ['issue URL', 'https://github.com/acme/web/issues/12'],
    ['pull URL', 'https://github.com/acme/web/pull/12'],
    ['URL in another letter case', 'https://github.com/Acme/WEB/issues/12'],
  ])('is still read: %s', async (_name, body) => {
    const { github, sources } = await resolve(body);

    // the read goes to the PR's repository
    expect(github.reads).toEqual(['acme/web#12']);
    // its text is available to the classifier
    expect(sources).toMatchObject([{ status: 'used', reason: null, text: 'Own issue\n\nbody' }]);
  });
});
