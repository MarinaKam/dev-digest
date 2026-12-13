import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EvalCaseInput } from '@devdigest/shared';
import { validateCase } from '../src/modules/eval/helpers.js';

const here = dirname(fileURLToPath(import.meta.url));
const CASES_FILE = join(here, '../src/db/eval-cases/security-reviewer.json');
const SPEC_FILE = join(here, '../../specs/eval-pipeline.md');

interface CuratedCase extends EvalCaseInput {
  origin: string;
}
interface CuratedFile {
  agent: string;
  cases: CuratedCase[];
}

const raw = readFileSync(CASES_FILE, 'utf8');
const file = JSON.parse(raw) as CuratedFile;
const cases = file.cases;

// Secret-like patterns are built from pieces, so this file holds no key itself.
const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['OpenAI-style key', new RegExp(['s', 'k-[A-Za-z0-9_-]{20,}'].join(''))],
  ['Anthropic-style key', new RegExp(['sk', '-ant-[A-Za-z0-9_-]{10,}'].join(''))],
  ['GitHub token', new RegExp(['gh[pousr]', '_[A-Za-z0-9]{30,}'].join(''))],
  ['GitHub fine-grained token', new RegExp(['github', '_pat_[A-Za-z0-9_]{20,}'].join(''))],
  ['Stripe key', new RegExp(['(?:sk|rk|pk)_', '(?:live|test)_[A-Za-z0-9]{10,}'].join(''))],
  ['AWS access key id', new RegExp(['(?:AKIA|ASIA)', '[0-9A-Z]{16}'].join(''))],
  ['private key block', new RegExp(['-----BEGIN ', '[A-Z ]*PRIVATE KEY-----'].join(''))],
];

describe('curated Security Reviewer cases (AC-52)', () => {
  it('belongs to the Security Reviewer', () => {
    expect(file.agent).toBe('Security Reviewer');
  });

  it('holds at least 8 cases, at least 3 of them must_not_flag', () => {
    expect(cases.length).toBeGreaterThanOrEqual(8);
    expect(cases.filter((c) => c.expectation.type === 'must_not_flag').length).toBeGreaterThanOrEqual(3);
  });

  it('has mostly real cases: more than half are not synthetic', () => {
    const synthetic = cases.filter((c) => /^synthetic/i.test(c.origin)).length;
    expect(cases.length - synthetic).toBeGreaterThan(cases.length / 2);
  });

  it('has unique names and an origin for each case', () => {
    const names = cases.map((c) => c.name.trim());
    expect(new Set(names).size).toBe(names.length);
    for (const c of cases) expect(c.origin.trim().length, c.name).toBeGreaterThan(0);
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s parses with the contract', (_name, c) => {
    const { origin: _origin, ...input } = c;
    expect(EvalCaseInput.strict().safeParse(input).success).toBe(true);
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s passes validateCase', (_name, c) => {
    const result = validateCase(c);
    expect(result).toMatchObject({ ok: true });
  });

  it.each(SECRET_PATTERNS)('has no %s', (_label, pattern) => {
    expect(raw).not.toMatch(pattern);
  });

  it('has the spec the origin notes refer to', () => {
    expect(existsSync(SPEC_FILE)).toBe(true);
  });
});
