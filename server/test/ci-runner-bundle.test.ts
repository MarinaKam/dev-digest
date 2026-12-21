import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalRunnerBundleReader } from '../src/adapters/github/runner-bundle.js';
import { readRunnerBundle } from '../src/modules/ci/bundle.js';

vi.mock('node:fs', () => ({
  lstatSync: vi.fn(),
  readdirSync: vi.fn(),
  readFileSync: vi.fn(),
}));

const root = fileURLToPath(new URL('../../agent-runner/dist/', import.meta.url));

afterEach(() => vi.resetAllMocks());

describe('local CI runner bundle', () => {
  it('exports the entry point and nested chunks from this repository', () => {
    const files = new Map([
      [resolve(root, 'index.js'), 'import "./chunks/review.js";'],
      [resolve(root, 'chunks/review.js'), 'export const review = true;'],
    ]);
    vi.mocked(lstatSync).mockImplementation((path) => ({
      isDirectory: () => !files.has(String(path)),
      isSymbolicLink: () => false,
      isFile: () => files.has(String(path)),
    }) as ReturnType<typeof lstatSync>);
    vi.mocked(readdirSync).mockImplementation((path) => {
      expect([root, resolve(root, 'chunks')]).toContain(String(path));
      return (String(path) === root ? ['index.js', 'chunks'] : ['review.js']) as ReturnType<typeof readdirSync>;
    });
    vi.mocked(readFileSync).mockImplementation((path) => {
      const contents = files.get(String(path));
      if (contents === undefined) throw new Error('Unexpected bundle path');
      return Buffer.from(contents);
    });

    expect(readRunnerBundle(new LocalRunnerBundleReader())).toEqual([
      { path: '.devdigest/runner/chunks/review.js', contents: 'export const review = true;', editable: false },
      { path: '.devdigest/runner/index.js', contents: 'import "./chunks/review.js";', editable: false },
    ]);
    expect(lstatSync).toHaveBeenCalledWith(root);
    expect(readFileSync).toHaveBeenCalledTimes(2);
  });

  it('reports an unavailable build without substituting another checkout', () => {
    vi.mocked(lstatSync).mockImplementation(() => { throw new Error('ENOENT'); });
    expect(() => readRunnerBundle(new LocalRunnerBundleReader())).toThrow(/agent-runner\/dist/);
    expect(lstatSync).toHaveBeenCalledWith(root);
    expect(readFileSync).not.toHaveBeenCalled();
  });
});
