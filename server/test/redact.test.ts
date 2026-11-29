import { describe, it, expect } from 'vitest';
import { redactSecrets, stripUrlCredentials } from '../src/platform/redact.js';

const FINE_GRAINED = 'github_pat_TEST3333333333333333333333_fake';
const CLASSIC = 'ghp_TEST0000000000000000000000000000fake';

describe('redactSecrets', () => {
  it.each([
    [`https://x-access-token:${FINE_GRAINED}@github.com/o/r.git`, 'https://[REDACTED]@github.com/o/r.git'],
    [`clone x-access-token:${CLASSIC} failed`, 'clone x-access-token:[REDACTED] failed'],
    [`Authorization: Basic eC1hY2Nlc3MtdG9rZW46c2VjcmV0`, 'Authorization: Basic [REDACTED]'],
    [`authorization: token ${CLASSIC}`, 'authorization: token [REDACTED]'],
    [`bare ${FINE_GRAINED} and ${CLASSIC}`, 'bare [REDACTED] and [REDACTED]'],
  ])('redacts %s', (input, expected) => {
    expect(redactSecrets(input)).toBe(expected);
  });

  it('leaves a plain message alone', () => {
    const msg = "fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403";
    expect(redactSecrets(msg)).toBe(msg);
  });
});

describe('stripUrlCredentials', () => {
  it('drops user and password from a URL', () => {
    expect(stripUrlCredentials(`https://x-access-token:${FINE_GRAINED}@github.com/o/r.git`)).toBe(
      'https://github.com/o/r.git',
    );
  });

  it('returns a plain URL and an scp-style address unchanged', () => {
    expect(stripUrlCredentials('https://github.com/o/r.git')).toBe('https://github.com/o/r.git');
    expect(stripUrlCredentials('git@github.com:o/r.git')).toBe('git@github.com:o/r.git');
  });
});
