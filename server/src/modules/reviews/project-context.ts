import { type PromptSpec, renderProjectContext } from '@devdigest/reviewer-core';
import { mergeContextPaths } from '../_shared/context-paths.js';
import { oneLine } from '../_shared/one-line.js';
import type { AgentContextPaths } from './types.js';

/**
 * Project context of one review run: the documents attached to the agent and
 * to its enabled linked skills, read from the repository clone. Application
 * logic only: the reader, the tokenizer and the logger are injected.
 *
 * Every line written to the run log carries paths and counts, never document
 * text (NFR-7). Paths come from the repository owner, so they go through
 * `oneLine`.
 */

export type ProjectDocRead = { ok: true; text: string } | { ok: false; reason: 'missing' | 'unreadable' };

export interface ProjectContextDeps {
  /** Folder of the repository clone; null when the repository has none. */
  clonePath: string | null;
  paths: AgentContextPaths;
  read: (clonePath: string, relPath: string) => Promise<ProjectDocRead>;
  /** False when the clone folder is gone from disk. */
  cloneExists: (clonePath: string) => Promise<boolean>;
  countTokens: (text: string) => number;
  runLog: { info: (msg: string) => void };
}

export interface ProjectContext {
  specs: PromptSpec[];
  /** Paths that were sent, in prompt order. */
  specsRead: string[];
  /** Attached paths that were skipped as missing or unreadable. */
  missing: string[];
  /** Token count of the rendered section body; null when nothing is sent. */
  tokens: number | null;
}

const EMPTY: ProjectContext = { specs: [], specsRead: [], missing: [], tokens: null };

export async function loadProjectContext(deps: ProjectContextDeps): Promise<ProjectContext> {
  const { clonePath, paths, read, cloneExists, countTokens, runLog } = deps;
  const merged = mergeContextPaths(
    paths.agent,
    paths.skills.map((s) => s.paths),
  );
  if (merged.length === 0) return EMPTY;
  if (!clonePath || !(await cloneExists(clonePath))) {
    runLog.info('project context skipped: repository not cloned');
    return EMPTY;
  }

  const specs: PromptSpec[] = [];
  const missing: string[] = [];
  for (const path of merged) {
    const doc = await read(clonePath, path);
    if (doc.ok) {
      specs.push({ path, text: doc.text });
    } else {
      missing.push(path);
      runLog.info(`project context: skipped ${oneLine(path)} (${doc.reason})`);
    }
  }
  if (specs.length === 0) return { ...EMPTY, missing };

  const tokens = countTokens(renderProjectContext(specs));
  const list = specs.map((s) => oneLine(s.path)).join(', ');
  runLog.info(`project context: ${specs.length} document(s) (${list}), ${tokens} tokens`);
  return { specs, specsRead: specs.map((s) => s.path), missing, tokens };
}
