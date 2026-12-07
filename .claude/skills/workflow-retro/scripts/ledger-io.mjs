// The only write the workflow retro makes: append one line to the ledger inside the repository.
// Invariant: bytes go only to a regular .md file under the real git root, and every path
// component from the root down to the target is a real folder (the target a regular file or
// absent), never a symlink of any kind. The final open uses O_NOFOLLOW and one descriptor.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, realpathSync, writeSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ledgerPathInside } from './retro-lib.mjs';

function refuse(msg) {
  throw new Error(`--ledger refused: ${msg}`);
}

/**
 * Opens the ledger for append and returns { fd, path }. root must be the git root; it is
 * resolved with realpath here. Folders that do not exist yet are created one level at a time,
 * each after its parent was verified. Throws on any refusal, before anything is written.
 */
export function openLedgerFd(root, relPath) {
  if (!root) refuse('no git repository (run it inside the repository)');
  const realRoot = realpathSync(root);
  const target = ledgerPathInside(realRoot, relPath, { resolve, relative, isAbsolute });
  if (!target) refuse(`it must be a .md file directly in docs/retros/ inside the repository (${realRoot})`);

  const parts = relative(realRoot, target).split(sep);
  let dir = realRoot;
  for (const part of parts.slice(0, -1)) {
    dir = join(dir, part);
    const st = lstatSync(dir, { throwIfNoEntry: false });
    if (!st) {
      mkdirSync(dir);
      const made = lstatSync(dir);
      if (made.isSymbolicLink() || !made.isDirectory()) refuse(`${relative(realRoot, dir)} is not a folder`);
    } else if (st.isSymbolicLink()) refuse(`${relative(realRoot, dir)} is a symlink`);
    else if (!st.isDirectory()) refuse(`${relative(realRoot, dir)} is not a folder`);
  }

  const st = lstatSync(target, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) refuse(`${relative(realRoot, target)} is a symlink`);
  if (st && !st.isFile()) refuse(`${relative(realRoot, target)} is not a regular file`);

  let fd;
  try {
    fd = openSync(target, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o644);
  } catch (err) {
    refuse(`cannot open ${relative(realRoot, target)}: ${err.code}`);
  }
  if (!fstatSync(fd).isFile()) {
    closeSync(fd);
    refuse(`${relative(realRoot, target)} is not a regular file`);
  }
  return { fd, path: relative(realRoot, target) };
}

/** Appends line to the ledger, writing header first when the file is empty. Returns the path relative to the root. */
export function appendLedger(root, relPath, header, line) {
  const { fd, path } = openLedgerFd(root, relPath);
  try {
    if (fstatSync(fd).size === 0) writeSync(fd, header);
    writeSync(fd, line);
  } finally {
    closeSync(fd);
  }
  return path;
}
