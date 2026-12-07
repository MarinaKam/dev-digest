import { describe, expect, it } from 'vitest';
import { renderProjectContext } from '@devdigest/reviewer-core';
import { loadProjectContext, type ProjectDocRead } from '../src/modules/reviews/project-context.js';
import type { AgentContextPaths } from '../src/modules/reviews/types.js';

const SECRET_TEXT = 'TOP-SECRET-DOCUMENT-BODY';

function setup(opts: {
  paths: AgentContextPaths;
  clonePath?: string | null;
  files?: Record<string, ProjectDocRead>;
  cloneExists?: boolean;
}) {
  const lines: string[] = [];
  const reads: string[] = [];
  const files = opts.files ?? {};
  const run = () =>
    loadProjectContext({
      clonePath: opts.clonePath === undefined ? '/clones/a' : opts.clonePath,
      paths: opts.paths,
      read: async (_clone, rel) => {
        reads.push(rel);
        return files[rel] ?? { ok: false, reason: 'missing' };
      },
      cloneExists: async () => opts.cloneExists ?? true,
      countTokens: (text) => text.length,
      runLog: { info: (m) => void lines.push(m) },
    });
  return { run, lines, reads };
}

const ok = (text: string): ProjectDocRead => ({ ok: true, text });

describe('loadProjectContext', () => {
  it('merges agent then skills in order, de-duplicated (AC-16)', async () => {
    const { run, reads } = setup({
      paths: {
        agent: ['a.md'],
        skills: [
          { skillName: 's1', paths: ['b.md', 'a.md'] },
          { skillName: 's2', paths: ['c.md'] },
        ],
      },
      files: { 'a.md': ok('A'), 'b.md': ok('B'), 'c.md': ok('C') },
    });
    const out = await run();
    expect(out.specsRead).toEqual(['a.md', 'b.md', 'c.md']);
    expect(out.specs.map((s) => s.text)).toEqual(['A', 'B', 'C']);
    expect(reads).toEqual(['a.md', 'b.md', 'c.md']);
  });

  it('logs nothing and returns empty when nothing is attached (AC-21)', async () => {
    const { run, lines, reads } = setup({ paths: { agent: [], skills: [{ skillName: 's', paths: [] }] } });
    const out = await run();
    expect(out).toEqual({ specs: [], specsRead: [], missing: [], tokens: null });
    expect(lines).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('logs "repository not cloned" when there is no clone path (AC-20)', async () => {
    const { run, lines, reads } = setup({ paths: { agent: ['a.md'], skills: [] }, clonePath: null });
    const out = await run();
    expect(out.specs).toEqual([]);
    expect(out.tokens).toBeNull();
    expect(lines).toEqual(['project context skipped: repository not cloned']);
    expect(reads).toEqual([]);
  });

  it('logs the same line when the clone folder is gone', async () => {
    const { run, lines } = setup({ paths: { agent: ['a.md'], skills: [] }, cloneExists: false });
    await run();
    expect(lines).toEqual(['project context skipped: repository not cloned']);
  });

  it('skips missing and unreadable paths with a log line each (AC-19)', async () => {
    const { run, lines } = setup({
      paths: { agent: ['gone.md', 'bad.md', 'good.md'], skills: [] },
      files: { 'bad.md': { ok: false, reason: 'unreadable' }, 'good.md': ok('G') },
    });
    const out = await run();
    expect(out.specsRead).toEqual(['good.md']);
    expect(out.missing).toEqual(['gone.md', 'bad.md']);
    expect(lines).toEqual([
      'project context: skipped gone.md (missing)',
      'project context: skipped bad.md (unreadable)',
      `project context: 1 document(s) (good.md), ${out.tokens} tokens`,
    ]);
  });

  it('when every path is skipped it sends nothing and logs no summary line', async () => {
    const { run, lines } = setup({ paths: { agent: ['gone.md'], skills: [] } });
    const out = await run();
    expect(out.specs).toEqual([]);
    expect(out.missing).toEqual(['gone.md']);
    expect(out.tokens).toBeNull();
    expect(lines).toEqual(['project context: skipped gone.md (missing)']);
  });

  it('tokens equal the count of renderProjectContext, with no size cut (AC-14, AC-23)', async () => {
    const big = 'word '.repeat(5000);
    const { run, lines } = setup({
      paths: { agent: ['specs/arch.md', 'docs/x.md'], skills: [] },
      files: { 'specs/arch.md': ok(big), 'docs/x.md': ok(big) },
    });
    const out = await run();
    expect(out.specs.map((s) => s.text)).toEqual([big, big]);
    expect(out.tokens).toBe(renderProjectContext(out.specs).length);
    expect(lines).toEqual([`project context: 2 document(s) (specs/arch.md, docs/x.md), ${out.tokens} tokens`]);
  });

  it('log lines carry paths and counts, never document text (NFR-7)', async () => {
    const { run, lines } = setup({
      paths: { agent: ['a.md', 'b.md'], skills: [] },
      files: { 'a.md': ok(SECRET_TEXT), 'b.md': { ok: false, reason: 'unreadable' } },
    });
    await run();
    expect(lines.join('\n')).not.toContain(SECRET_TEXT);
  });

  it('flattens a path that carries a line break', async () => {
    const { run, lines } = setup({ paths: { agent: ['a\nb.md'], skills: [] } });
    await run();
    expect(lines[0]).toBe('project context: skipped a b.md (missing)');
  });
});
