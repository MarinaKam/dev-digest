import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileContextGlobs, DEFAULT_CONTEXT_GLOBS } from '../src/modules/_shared/context-paths.js';
import {
  readCloneDocStrict,
  walkContextDocs,
  writeCloneDocAtomic,
} from '../src/platform/clone-docs.js';

const matcher = compileContextGlobs(DEFAULT_CONTEXT_GLOBS);
const SECRET = 'SECRET-OUTSIDE-THE-CLONE';

let base: string;
let clone: string;

async function put(rel: string, text = '# doc\n'): Promise<void> {
  const full = join(clone, rel);
  await mkdir(join(full, '..'), { recursive: true });
  await writeFile(full, text);
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'clone-docs-'));
  clone = join(base, 'clone');
  await mkdir(clone, { recursive: true });
  await mkdir(join(base, 'outside'), { recursive: true });
  await writeFile(join(base, 'outside', 'secret.md'), SECRET);
});

afterAll(async () => {
  await chmod(join(clone, 'ro'), 0o755).catch(() => undefined);
  await rm(base, { recursive: true, force: true });
});

describe('walkContextDocs', () => {
  let walkClone: string;
  beforeAll(async () => {
    walkClone = join(base, 'walk');
    const files = [
      'specs/b.md',
      'specs/a.md',
      'docs/guide.md',
      'docs/notes.txt',
      'other/readme.md',
      '.devdigest/specs/a.md',
      'node_modules/pkg/docs/x.md',
      'dist/docs/x.md',
      '.git/docs/x.md',
      'pkg/vendor/docs/x.md',
      'docs/bad"name.md',
      'docs/a<b>.md',
    ];
    for (const f of files) {
      await mkdir(join(walkClone, f, '..'), { recursive: true });
      await writeFile(join(walkClone, f), '# x');
    }
    await symlink(join(base, 'outside', 'secret.md'), join(walkClone, 'docs', 'link.md'));
    await mkdir(join(base, 'outside', 'specs'), { recursive: true });
    await writeFile(join(base, 'outside', 'specs', 'z.md'), SECRET);
    await symlink(join(base, 'outside'), join(walkClone, 'linked-dir'));
    await symlink(join(walkClone, 'docs'), join(walkClone, 'docs-alias'));
  });

  it('keeps matching docs sorted by path, skips symlinks, excluded folders and unsafe names (AC-1, AC-2)', async () => {
    const { docs, limited } = await walkContextDocs(walkClone, matcher, 100);
    expect(docs.map((d) => d.path)).toEqual([
      '.devdigest/specs/a.md',
      'docs/guide.md',
      'specs/a.md',
      'specs/b.md',
    ]);
    expect(limited).toBe(false);
    expect(docs[0]).toMatchObject({ sizeBytes: 3 });
    expect(docs[0]?.mtimeMs).toBeGreaterThan(0);
  });

  it('returns the first cap docs and limited when more matched', async () => {
    const { docs, limited } = await walkContextDocs(walkClone, matcher, 2);
    expect(docs.map((d) => d.path)).toEqual(['.devdigest/specs/a.md', 'docs/guide.md']);
    expect(limited).toBe(true);
    const exact = await walkContextDocs(walkClone, matcher, 4);
    expect(exact.limited).toBe(false);
  });

  it('applies the matcher', async () => {
    const only = compileContextGlobs(['other/*.md']);
    const { docs } = await walkContextDocs(walkClone, only, 10);
    expect(docs.map((d) => d.path)).toEqual(['other/readme.md']);
  });
});

describe('readCloneDocStrict', () => {
  beforeAll(async () => {
    await put('docs/ok.md', 'héllo');
    await mkdir(join(clone, 'docs', 'dir.md'), { recursive: true });
    await writeFile(join(clone, 'docs', 'bad.md'), Buffer.from([0x66, 0xff, 0xfe, 0x6f]));
    await symlink(join(base, 'outside', 'secret.md'), join(clone, 'docs', 'out.md'));
    await symlink('ok.md', join(clone, 'docs', 'in.md'));
  });

  it('reads valid text', async () => {
    expect(await readCloneDocStrict(clone, 'docs/ok.md')).toEqual({ ok: true, text: 'héllo' });
  });
  it('accepts a symlink that stays inside the clone (EC-3)', async () => {
    expect(await readCloneDocStrict(clone, 'docs/in.md')).toEqual({ ok: true, text: 'héllo' });
  });
  it('missing file -> missing', async () => {
    expect(await readCloneDocStrict(clone, 'docs/none.md')).toEqual({ ok: false, reason: 'missing' });
  });
  it('directory, outside link, invalid UTF-8, traversal, absolute -> unreadable (EC-16)', async () => {
    for (const rel of ['docs/dir.md', 'docs/out.md', 'docs/bad.md', '../outside/secret.md', join(base, 'outside', 'secret.md')]) {
      expect(await readCloneDocStrict(clone, rel)).toEqual({ ok: false, reason: 'unreadable' });
    }
  });
});

describe('writeCloneDocAtomic', () => {
  beforeAll(async () => {
    await put('docs/w.md', 'old');
    await chmod(join(clone, 'docs', 'w.md'), 0o640);
    await writeFile(join(base, 'outside', 'target.md'), 'TARGET');
    await symlink(join(base, 'outside', 'target.md'), join(clone, 'docs', 'sym.md'));
    await symlink('w.md', join(clone, 'docs', 'inner-sym.md'));
    await symlink(join(base, 'outside'), join(clone, 'escape'));
    await mkdir(join(clone, 'docs', 'adir.md'), { recursive: true });
    await put('ro/r.md', 'keep');
  });

  it('replaces the content, keeps the mode, leaves no temp file (AC-33)', async () => {
    await writeCloneDocAtomic(clone, 'docs/w.md', 'new ✓');
    expect(await readFile(join(clone, 'docs', 'w.md'), 'utf8')).toBe('new ✓');
    expect((await stat(join(clone, 'docs', 'w.md'))).mode & 0o777).toBe(0o640);
    expect((await readdir(join(clone, 'docs'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses a symlink, a directory, a missing file, outside paths; the symlink target stays identical', async () => {
    const before = await readFile(join(base, 'outside', 'target.md'));
    const refused = [
      'docs/sym.md',
      'docs/inner-sym.md',
      'docs/adir.md',
      'docs/missing.md',
      'escape/target.md',
      '../outside/target.md',
      'docs/../../outside/target.md',
      join(base, 'outside', 'target.md'),
      'docs/a\0.md',
    ];
    for (const rel of refused) {
      await expect(writeCloneDocAtomic(clone, rel, 'PWNED')).rejects.toThrow();
    }
    expect(Buffer.compare(await readFile(join(base, 'outside', 'target.md')), before)).toBe(0);
    expect(await readFile(join(clone, 'docs', 'w.md'), 'utf8')).toBe('new ✓');
    expect(await readdir(join(base, 'outside'))).not.toContain('docs');
  });

  it('a failed write leaves the previous content and no temp file (AC-38)', async () => {
    await chmod(join(clone, 'ro'), 0o555);
    try {
      await expect(writeCloneDocAtomic(clone, 'ro/r.md', 'changed')).rejects.toThrow();
    } finally {
      await chmod(join(clone, 'ro'), 0o755);
    }
    expect(await readFile(join(clone, 'ro', 'r.md'), 'utf8')).toBe('keep');
    expect(await readdir(join(clone, 'ro'))).toEqual(['r.md']);
  });
});
