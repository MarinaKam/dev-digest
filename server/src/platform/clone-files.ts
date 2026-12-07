import { open, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';

/**
 * Resolve one file of a repository clone to its real path.
 *
 * Invariant: the server touches only a regular file whose real path (after
 * every symlink is resolved) is inside the real path of the clone. A repository
 * is written by whoever pushed to it, so a path may be a symlink (`package.json`
 * -> `../../.env`), sit under a symlinked folder, or climb out with `..`; any
 * of them would send a file of this machine to the model provider. Such a path
 * throws, like a missing file, so every caller's "unreadable" branch handles it.
 * A missing file rejects with the `ENOENT` error of `realpath`.
 */
export async function resolveCloneFile(clonePath: string, relPath: string): Promise<string> {
  if (isAbsolute(relPath) || relPath.includes('\0')) {
    throw new Error(`Refused to read ${relPath}: not a path inside the clone`);
  }
  const root = await realpath(clonePath);
  const target = await realpath(join(root, relPath));
  if (!target.startsWith(root + sep)) {
    throw new Error(`Refused to read ${relPath}: it resolves outside the clone`);
  }
  const info = await stat(target);
  if (!info.isFile()) {
    throw new Error(`Refused to read ${relPath}: not a regular file`);
  }
  return target;
}

/** Read one file of a repository clone as text, through the guard of `resolveCloneFile`. */
export async function readCloneFile(clonePath: string, relPath: string): Promise<string> {
  return readFile(await resolveCloneFile(clonePath, relPath), 'utf8');
}

/**
 * Read at most `maxBytes` of the start of one file of a repository clone, through
 * the guard of `resolveCloneFile`. A large manifest is never read whole. A cut in
 * the middle of a multi-byte character yields a replacement character at the end.
 */
export async function readCloneFileHead(
  clonePath: string,
  relPath: string,
  maxBytes: number,
): Promise<string> {
  const target = await resolveCloneFile(clonePath, relPath);
  const handle = await open(target, 'r');
  try {
    const buf = Buffer.alloc(Math.max(0, maxBytes));
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}
