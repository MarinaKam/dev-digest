import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunnerBundleReader } from '../../modules/ci/ports.js';

export class LocalRunnerBundleReader implements RunnerBundleReader {
  private readonly root = fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url));

  list(): string[] {
    const walk = (dir: string, prefix = ''): string[] => {
      if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink()) throw new Error('Unsafe bundle directory');
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        const stat = lstatSync(path);
        if (stat.isSymbolicLink()) throw new Error('Bundle symlink');
        if (stat.isDirectory()) return walk(path, `${prefix}${name}/`);
        if (!stat.isFile()) throw new Error('Bundle is not a regular file');
        return [`${prefix}${name}`];
      });
    };
    return walk(this.root);
  }

  read(path: string): string {
    const bytes = readFileSync(join(this.root, path));
    // CiFile is text. Refuse non-text bytes instead of corrupting a native chunk.
    const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return contents;
  }
}
