import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const serverShared = resolve(here, '../src/vendor/shared');
const clientShared = resolve(here, '../../client/src/vendor/shared');

/** Every file under `root`, as sorted paths relative to it. */
function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(relative(root, full));
    }
  };
  walk(root);
  return out.sort();
}

describe('vendor/shared mirror', () => {
  const serverFiles = listFiles(serverShared);
  const clientFiles = listFiles(clientShared);

  it('holds the same file names in both copies', () => {
    expect(clientFiles).toEqual(serverFiles);
  });

  it.each(serverFiles)('%s is byte-identical in both copies', (file) => {
    const a = readFileSync(join(serverShared, file));
    const b = readFileSync(join(clientShared, file));
    expect(b.equals(a)).toBe(true);
  });
});
