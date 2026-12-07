import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTEXT_GLOBS,
  MAX_ATTACHED_PATHS,
  MAX_CONTEXT_PATH_CHARS,
  compileContextGlobs,
  contextDocKind,
  isSafeContextPath,
  mergeContextPaths,
  validateAttachmentPaths,
} from '../src/modules/_shared/context-paths.js';

const defaults = compileContextGlobs(DEFAULT_CONTEXT_GLOBS);

describe('compileContextGlobs', () => {
  it('default glob matches nested, hidden and root folders', () => {
    expect(defaults('.devdigest/specs/x.md')).toBe(true);
    expect(defaults('a/docs/b/c.md')).toBe(true);
    expect(defaults('docs/a.md')).toBe(true);
    expect(defaults('packages/x/insights/y.md')).toBe(true);
  });

  it('default glob misses other folders and non-md files', () => {
    expect(defaults('README.md')).toBe(false);
    expect(defaults('src/notes/a.md')).toBe(false);
    expect(defaults('docs/a.txt')).toBe(false);
    expect(defaults('mydocs/a.md')).toBe(false);
  });

  it('* and ? stay inside one segment', () => {
    const m = compileContextGlobs(['docs/*.md', 'a?/b.md']);
    expect(m('docs/a.md')).toBe(true);
    expect(m('docs/x/a.md')).toBe(false);
    expect(m('ab/b.md')).toBe(true);
    expect(m('a/b.md')).toBe(false);
    expect(m('a/x/b.md')).toBe(false);
  });

  it('a list matches when any glob matches', () => {
    const m = compileContextGlobs(['notes/*.md', 'wiki/**/*.md']);
    expect(m('notes/a.md')).toBe(true);
    expect(m('wiki/a/b.md')).toBe(true);
    expect(m('other/a.md')).toBe(false);
  });

  it('refuses a glob that does not end in .md', () => {
    expect(() => compileContextGlobs(['docs/**'])).toThrow(/docs\/\*\*/);
    expect(() => compileContextGlobs(['**/*.txt'])).toThrow();
    expect(() => compileContextGlobs([''])).toThrow();
  });

  it.each(['docs/[a].md', 'docs/(a).md', 'docs/!a.md', 'docs/+(a).md', 'docs/\\a.md', '{a,{b,c}}.md', '{a.md', 'a}.md', 'a,b.md'])(
    'refuses unsupported syntax %s',
    (glob) => {
      expect(() => compileContextGlobs([glob])).toThrow();
    },
  );
});

describe('isSafeContextPath (AC-15 rule table)', () => {
  it('accepts a plain relative .md path', () => {
    expect(isSafeContextPath('docs/a.md')).toBe(true);
    expect(isSafeContextPath('.devdigest/specs/my file.md')).toBe(true);
    expect(isSafeContextPath(`${'d'.repeat(MAX_CONTEXT_PATH_CHARS - 3)}.md`)).toBe(true);
  });

  it.each([
    ['double quote', 'docs/a"b.md'],
    ['less-than', 'docs/a<b.md'],
    ['greater-than', 'docs/a>b.md'],
    ['backslash', 'docs\\a.md'],
    ['newline', 'docs/a\nb.md'],
    ['NUL', 'docs/a\0b.md'],
    ['control char', 'docs/a\u0007.md'],
    ['line separator', 'docs/a\u2028b.md'],
    ['dotdot segment', 'docs/../a.md'],
    ['leading dotdot', '../a.md'],
    ['absolute', '/etc/docs/a.md'],
    ['drive letter', 'C:/docs/a.md'],
    ['not .md', 'docs/a.txt'],
    ['empty', ''],
    ['empty segment', 'docs//a.md'],
    ['dot segment', 'docs/./a.md'],
    ['513 chars', `${'d'.repeat(MAX_CONTEXT_PATH_CHARS - 2)}.md`],
  ])('refuses %s', (_name, path) => {
    expect(isSafeContextPath(path)).toBe(false);
  });
});

describe('contextDocKind', () => {
  it('kind is the nearest specs/docs/insights folder, docs for custom globs', () => {
    expect(contextDocKind('specs/a.md')).toBe('specs');
    expect(contextDocKind('docs/specs/a.md')).toBe('specs');
    expect(contextDocKind('specs/docs/a.md')).toBe('docs');
    expect(contextDocKind('a/insights/b/c.md')).toBe('insights');
    expect(contextDocKind('notes/a.md')).toBe('docs');
    expect(contextDocKind('a.md')).toBe('docs');
    // the file name itself is not a folder
    expect(contextDocKind('notes/specs.md')).toBe('docs');
  });
});

describe('validateAttachmentPaths', () => {
  it('returns no problem for a valid list', () => {
    expect(validateAttachmentPaths(['docs/a.md', 'specs/b.md'], defaults)).toEqual([]);
    expect(validateAttachmentPaths([], defaults)).toEqual([]);
  });

  it('reports unsafe, glob miss and duplicate', () => {
    expect(validateAttachmentPaths(['docs/../a.md'], defaults)).toEqual([
      { path: 'docs/../a.md', reason: 'unsafe' },
    ]);
    expect(validateAttachmentPaths(['/docs/a.md'], defaults)[0]?.reason).toBe('unsafe');
    expect(validateAttachmentPaths(['docs/a.txt'], defaults)[0]?.reason).toBe('unsafe');
    expect(validateAttachmentPaths(['src/a.md'], defaults)).toEqual([
      { path: 'src/a.md', reason: 'no_glob_match' },
    ]);
    expect(validateAttachmentPaths(['docs/a.md', 'docs/a.md'], defaults)).toEqual([
      { path: 'docs/a.md', reason: 'duplicate' },
    ]);
  });

  it('accepts 30 paths and refuses 31', () => {
    const make = (n: number) => Array.from({ length: n }, (_, i) => `docs/${i}.md`);
    expect(validateAttachmentPaths(make(MAX_ATTACHED_PATHS), defaults)).toEqual([]);
    expect(validateAttachmentPaths(make(MAX_ATTACHED_PATHS + 1), defaults)).toEqual([
      { path: null, reason: 'too_many' },
    ]);
  });

  it('refuses a 513-char path', () => {
    const long = `docs/${'a'.repeat(MAX_CONTEXT_PATH_CHARS - 7)}.md`;
    expect(long.length).toBe(MAX_CONTEXT_PATH_CHARS + 1);
    expect(validateAttachmentPaths([long], defaults)[0]?.reason).toBe('unsafe');
  });
});

describe('mergeContextPaths', () => {
  it('mergeContextPaths: agent [a], skill1 [b,a], skill2 [c] → [a,b,c]', () => {
    expect(mergeContextPaths(['a.md'], [['b.md', 'a.md'], ['c.md']])).toEqual(['a.md', 'b.md', 'c.md']);
  });

  it('handles empty inputs and keeps the first position', () => {
    expect(mergeContextPaths([], [])).toEqual([]);
    expect(mergeContextPaths([], [['x.md'], ['x.md', 'y.md']])).toEqual(['x.md', 'y.md']);
  });
});
