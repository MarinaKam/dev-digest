import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readFile, readdir, realpath, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { type ContextPathMatcher, isSafeContextPath } from '../modules/_shared/context-paths.js';
import { EXCLUDED_DIRS } from '../modules/_shared/excluded-dirs.js';
import { resolveCloneFile } from './clone-files.js';

/**
 * Project-context documents inside a repository clone: guarded discovery,
 * strict read and atomic save. The repository author controls every name and
 * symlink in the clone, so nothing here follows a link out of it.
 */

export interface CloneDocEntry {
  path: string;
  sizeBytes: number;
  mtimeMs: number;
}

export type CloneDocRead = { ok: true; text: string } | { ok: false; reason: 'missing' | 'unreadable' };

const EXCLUDED = new Set<string>(EXCLUDED_DIRS);

/** Code-unit order, not locale order, so the listing is the same on every machine. */
function byPath(a: CloneDocEntry, b: CloneDocEntry): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * List the regular `.md` files of the clone that pass `isSafeContextPath` and
 * the matcher. A symlink (file or folder) is never followed or listed; the
 * folders of `EXCLUDED_DIRS` are skipped at any depth. Sorted by path; returns
 * the first `cap` and `limited: true` when more matched.
 */
export async function walkContextDocs(
  clonePath: string,
  matcher: ContextPathMatcher,
  cap: number,
): Promise<{ docs: CloneDocEntry[]; limited: boolean }> {
  const found: CloneDocEntry[] = [];

  async function walk(relDir: string): Promise<void> {
    const entries = await readdir(join(clonePath, relDir), { withFileTypes: true });
    for (const entry of entries) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!EXCLUDED.has(entry.name)) await walk(rel);
        continue;
      }
      if (!entry.isFile() || !isSafeContextPath(rel) || !matcher(rel)) continue;
      try {
        const info = await lstat(join(clonePath, rel));
        if (info.isFile()) found.push({ path: rel, sizeBytes: info.size, mtimeMs: info.mtimeMs });
      } catch {
        // vanished between readdir and lstat: not a document any more
      }
    }
  }

  await walk('');
  found.sort(byPath);
  return { docs: found.slice(0, cap), limited: found.length > cap };
}

/**
 * Read one document as UTF-8 text. `missing` when the file does not exist;
 * `unreadable` for a guard refusal (outside the clone, not a regular file),
 * a read error or invalid UTF-8. A symlink that stays inside the clone is read.
 * Never throws.
 */
export async function readCloneDocStrict(clonePath: string, relPath: string): Promise<CloneDocRead> {
  let target: string;
  try {
    target = await resolveCloneFile(clonePath, relPath);
  } catch (err) {
    return { ok: false, reason: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  try {
    const bytes = await readFile(target);
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch (err) {
    return { ok: false, reason: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
}

/**
 * Replace the content of an existing document, atomically. Throws `Error`
 * (the caller maps it to a 400) when the path is absolute, contains `..` or
 * NUL, the target is missing, is a symlink or not a regular file, or its
 * parent resolves outside the clone. Never creates a document and never calls git.
 * The content goes to a temp file in the same folder (flag `wx`, mode of the
 * target, fsync) and is renamed over the target; on any error the temp file is
 * removed and the previous content stays.
 */
export async function writeCloneDocAtomic(clonePath: string, relPath: string, content: string): Promise<void> {
  if (isAbsolute(relPath) || relPath.includes('\0') || relPath.split('/').includes('..')) {
    throw new Error(`Refused to write ${relPath}: not a path inside the clone`);
  }
  const root = await realpath(clonePath);
  const target = join(root, relPath);
  const info = await lstat(target);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error(`Refused to write ${relPath}: not a regular file`);
  }
  const parent = await realpath(dirname(target));
  if (parent !== root && !parent.startsWith(root + sep)) {
    throw new Error(`Refused to write ${relPath}: it resolves outside the clone`);
  }
  const mode = (await stat(target)).mode & 0o7777;
  const tmp = join(parent, `.${randomBytes(8).toString('hex')}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, mode);
    await handle.writeFile(content, 'utf8');
    await handle.chmod(mode);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tmp, join(parent, basename(target)));
  } catch (err) {
    await handle?.close().catch(() => undefined);
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}
