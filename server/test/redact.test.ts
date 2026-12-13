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
    ['key sk-or-v1-abc123def456abc123def456abc123 rejected', 'key [REDACTED] rejected'],
    ['401 sk-ant-api03-AbC123_dEf456-GhI789jKl012 invalid', '401 [REDACTED] invalid'],
    ['Incorrect API key provided: sk-proj-Ab12Cd34Ef56Gh78Ij90Kl12', 'Incorrect API key provided: [REDACTED]'],
    ['bad sk-abcdefghijklmnopqrstuvwxyz0123456789ABCD', 'bad [REDACTED]'],
    ['OPENAI_API_KEY=sk-abcdefghijklmnop1234567890', 'OPENAI_API_KEY=[REDACTED]'],
    ['ftp://user:hunter2@host/x', 'ftp://[REDACTED]@host/x'],
  ])('redacts %s', (input, expected) => {
    expect(redactSecrets(input)).toBe(expected);
  });

  it('leaves a plain message alone', () => {
    const msg = "fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403";
    expect(redactSecrets(msg)).toBe(msg);
  });

  it('leaves ordinary words and hyphenated names that start like a key alone', () => {
    for (const msg of [
      'task-force-assignment-overview-2024',
      'risk-assessment-framework-document-1',
      'install sk-learn-pipeline-configuration',
      'the sk- prefix and sk-short1',
    ]) {
      expect(redactSecrets(msg)).toBe(msg);
    }
  });

  it.each([
    ['sk- run', 'sk-'.repeat(40_000)],
    ['dotted run', 'a.'.repeat(60_000)],
    ['letter run', 'a'.repeat(120_000)],
    ['scheme run', 'https://'.repeat(15_000)],
  ])('stays linear on a hostile %s (no ReDoS)', (_name, hostile) => {
    // Unbounded, the sk- lookaheads and the URL-userinfo scheme were quadratic:
    // 120 KB took 2-3 s and blocked the event loop.
    const started = performance.now();
    redactSecrets(hostile);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('still redacts userinfo with an ordinary scheme', () => {
    expect(redactSecrets('git+ssh://user:pw@host/x')).toBe('git+ssh://[REDACTED]@host/x');
  });

  it('still redacts a key that follows a hostile run', () => {
    const key = 'sk-or-v1-0123456789abcdef0123456789abcdef';
    expect(redactSecrets(`${'sk-'.repeat(100)} ${key}`)).not.toContain(key);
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
