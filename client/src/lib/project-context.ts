/* project-context.ts — pure helpers of the Project Context UI: number and age
   formats, the document rows of both editor tabs, and the attachment list edits. */
import type { ContextDoc, ContextDocKind } from "@devdigest/shared";

/** Above this many tokens a run's project context shows the soft-cap badge (AC-14). */
export const SOFT_CAP_TOKENS = 4000;

/** `999 -> "999"`, `1000 -> "1k"`, `4200 -> "4.2k"`, `4000 -> "4k"` (NFR-5). */
export function formatCompactTokens(n: number): string {
  if (n < 1000) return String(n);
  return `${Math.round(n / 100) / 10}k`;
}

/** A duration in ms as `30s`, `5m`, `2h` or `3d` (the largest whole unit). */
export function formatAgeShort(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** `specs/a/b.md -> { name: "b.md", folder: "specs/a/" }`; the folder is empty at the root. */
export function splitDocPath(path: string): { name: string; folder: string } {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? { name: path, folder: "" } : { name: path.slice(cut + 1), folder: path.slice(0, cut + 1) };
}

/** One line of the document list of a Context tab. */
export interface DocRow {
  path: string;
  name: string;
  folder: string;
  attached: boolean;
  /** Attached, but not among the repository's documents (AC-13). */
  missing: boolean;
  /** Null for a missing row. */
  kind: ContextDocKind | null;
  /** 0 for a missing row. */
  tokens: number;
}

function toRow(path: string, doc: ContextDoc | undefined, attached: boolean): DocRow {
  return { path, ...splitDocPath(path), attached, missing: !doc, kind: doc?.kind ?? null, tokens: doc?.tokens ?? 0 };
}

/** Attached documents first in stored order (absent ones flagged `missing`), then the others by path. */
export function buildDocRows(docs: readonly ContextDoc[], attachedPaths: readonly string[]): DocRow[] {
  const byPath = new Map(docs.map((doc) => [doc.path, doc]));
  const attached = [...new Set(attachedPaths)];
  const taken = new Set(attached);
  const rest = docs.filter((doc) => !taken.has(doc.path)).sort((a, b) => a.path.localeCompare(b.path));
  return [
    ...attached.map((path) => toRow(path, byPath.get(path), true)),
    ...rest.map((doc) => toRow(doc.path, doc, false)),
  ];
}

/** Rows whose file name or folder contains the query, case-insensitively. */
export function filterDocRows(rows: readonly DocRow[], query: string): DocRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((row) => row.name.toLowerCase().includes(q) || row.folder.toLowerCase().includes(q));
}

/** Detach a path that is attached; otherwise attach it at the end (AC-12). */
export function toggleAttached(paths: readonly string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

/** Move an attached path one place up (-1) or down (1); unchanged at the ends or when absent. */
export function moveAttached(paths: readonly string[], path: string, direction: -1 | 1): string[] {
  const from = paths.indexOf(path);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= paths.length) return [...paths];
  const next = [...paths];
  next.splice(from, 1);
  next.splice(to, 0, path);
  return next;
}

/** Drop-reorder: take `fromPath` out and put it at the position `toPath` has. */
export function reorderAttached(paths: readonly string[], fromPath: string, toPath: string): string[] {
  const from = paths.indexOf(fromPath);
  const to = paths.indexOf(toPath);
  if (from < 0 || to < 0 || from === to) return [...paths];
  const next = [...paths];
  next.splice(from, 1);
  next.splice(to, 0, fromPath);
  return next;
}

export interface RunTokenTotals {
  total: number;
  fromAgent: number;
  fromSkills: number;
}

/**
 * Tokens one run would send: the agent's own documents, then the ones inherited
 * from its skills that the agent does not already hold (AC-16 de-duplication).
 * Only paths present in the listing are counted.
 */
export function runTokenTotals(
  ownPaths: readonly string[],
  inherited: ReadonlyArray<{ path: string }>,
  docs: readonly ContextDoc[],
): RunTokenTotals {
  const tokens = new Map(docs.map((doc) => [doc.path, doc.tokens]));
  const own = new Set(ownPaths);
  const sum = (paths: Iterable<string>) => [...paths].reduce((acc, path) => acc + (tokens.get(path) ?? 0), 0);
  const fromAgent = sum(own);
  const fromSkills = sum(new Set(inherited.map((item) => item.path).filter((path) => !own.has(path))));
  return { total: fromAgent + fromSkills, fromAgent, fromSkills };
}
