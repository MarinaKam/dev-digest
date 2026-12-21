import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunnerBundleReader } from '../../modules/ci/ports.js';

interface BundleFileSystem {
  lstatSync(path: string): { isDirectory(): boolean; isSymbolicLink(): boolean; isFile(): boolean };
  readdirSync(path: string): string[];
  readFileSync(path: string): Uint8Array;
}

export class LocalRunnerBundleReader implements RunnerBundleReader {
  private readonly root = fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url));

  constructor(private readonly io: BundleFileSystem = { lstatSync, readdirSync, readFileSync }) {}

  list(): string[] {
    const walk = (dir: string, prefix = ''): string[] => {
      if (!this.io.lstatSync(dir).isDirectory() || this.io.lstatSync(dir).isSymbolicLink()) throw new Error('Unsafe bundle directory');
      return this.io.readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        const stat = this.io.lstatSync(path);
        if (stat.isSymbolicLink()) throw new Error('Bundle symlink');
        if (stat.isDirectory()) return walk(path, `${prefix}${name}/`);
        if (!stat.isFile()) throw new Error('Bundle is not a regular file');
        return [`${prefix}${name}`];
      });
    };
    return walk(this.root);
  }

  read(path: string): string {
    const bytes = this.io.readFileSync(join(this.root, path));
    // CiFile is text. Refuse non-text bytes instead of corrupting a native chunk.
    const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return contents;
  }
}
