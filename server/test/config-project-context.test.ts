import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/platform/config.js';
import { DEFAULT_CONTEXT_GLOBS } from '../src/modules/_shared/context-paths.js';

const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db.example.test:5432/x' };
const load = (extra: Record<string, string>) => loadConfig({ ...base, ...extra } as NodeJS.ProcessEnv);

describe('PROJECT_CONTEXT_GLOBS', () => {
  it('defaults to the specs/docs/insights glob', () => {
    expect(load({}).projectContextGlobs).toEqual([...DEFAULT_CONTEXT_GLOBS]);
    expect(load({}).projectContextGlobs).toEqual(['**/{specs,docs,insights}/**/*.md']);
  });

  it('empty or blank falls back to the default', () => {
    expect(load({ PROJECT_CONTEXT_GLOBS: '' }).projectContextGlobs).toEqual([...DEFAULT_CONTEXT_GLOBS]);
    expect(load({ PROJECT_CONTEXT_GLOBS: ' , ' }).projectContextGlobs).toEqual([...DEFAULT_CONTEXT_GLOBS]);
  });

  it('parses a comma-separated, trimmed custom list', () => {
    expect(load({ PROJECT_CONTEXT_GLOBS: ' notes/*.md , wiki/**/*.md ' }).projectContextGlobs).toEqual([
      'notes/*.md',
      'wiki/**/*.md',
    ]);
  });

  it('refuses a glob that does not end in .md, naming it', () => {
    expect(() => load({ PROJECT_CONTEXT_GLOBS: 'docs/**' })).toThrow(/docs\/\*\*/);
  });

  it('refuses unsupported glob syntax, naming it', () => {
    expect(() => load({ PROJECT_CONTEXT_GLOBS: 'docs/[a].md' })).toThrow(/docs\/\[a\]\.md/);
  });

  it('still refuses the development database under NODE_ENV=test', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgres://u:p@localhost:5432/x' } as NodeJS.ProcessEnv),
    ).toThrow(/development database/);
  });
});
