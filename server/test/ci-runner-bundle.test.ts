import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { LocalRunnerBundleReader } from '../src/adapters/github/runner-bundle.js';
import { readRunnerBundle } from '../src/modules/ci/bundle.js';

const root = fileURLToPath(new URL('../../agent-runner/dist/', import.meta.url));

describe('local CI runner bundle', () => {
  it('exports the entry point and nested chunks from this repository', () => {
    const files = new Map([
      [resolve(root, 'index.js'), 'import "./chunks/review.js";'],
      [resolve(root, 'chunks/review.js'), 'export const review = true;'],
    ]);
    const io = {
      lstatSync: vi.fn((path: string) => ({
        isDirectory: () => !files.has(path),
        isSymbolicLink: () => false,
        isFile: () => files.has(path),
      })),
      readdirSync: (path: string) => {
        // Traversal stays within this checkout's build, including nested chunks.
        expect([root, resolve(root, 'chunks')]).toContain(path);
        return path === root ? ['index.js', 'chunks'] : ['review.js'];
      },
      readFileSync: vi.fn((path: string) => {
        const contents = files.get(path);
        if (contents === undefined) throw new Error('Unexpected bundle path');
        return Buffer.from(contents);
      }),
    };

    // The exported bundle preserves both the entry point and its imported chunk.
    expect(readRunnerBundle(new LocalRunnerBundleReader(io))).toEqual([
      { path: '.devdigest/runner/chunks/review.js', contents: 'export const review = true;', editable: false },
      { path: '.devdigest/runner/index.js', contents: 'import "./chunks/review.js";', editable: false },
    ]);
    // Only this checkout's build is inspected and each file is read once.
    expect(io.lstatSync).toHaveBeenCalledWith(root);
    expect(io.readFileSync).toHaveBeenCalledTimes(2);
  });

  it('reports an unavailable build without substituting another checkout', () => {
    const io = {
      lstatSync: vi.fn((): never => { throw new Error('ENOENT'); }),
      readdirSync: vi.fn(() => []),
      readFileSync: vi.fn(() => new Uint8Array()),
    };
    // A missing build gives actionable guidance before any file read or fallback.
    expect(() => readRunnerBundle(new LocalRunnerBundleReader(io))).toThrow(/agent-runner\/dist/);
    expect(io.lstatSync).toHaveBeenCalledWith(root);
    expect(io.readdirSync).not.toHaveBeenCalled();
    expect(io.readFileSync).not.toHaveBeenCalled();
  });
});
