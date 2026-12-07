import type { ContextDoc } from '@devdigest/shared';
import { contextDocKind } from '../_shared/context-paths.js';
import { MAX_SAVE_BYTES } from './constants.js';
import type { CloneJobRef, CloneState, ListedDoc, SaveContentProblem } from './types.js';

/** Map one listed document to the shared contract. */
export function toContextDoc(
  doc: Pick<ListedDoc, 'path' | 'sizeBytes'>,
  tokens: number,
  usedByAgents: number,
): ContextDoc {
  return {
    path: doc.path,
    kind: contextDocKind(doc.path),
    size_bytes: doc.sizeBytes,
    tokens,
    used_by_agents: usedByAgents,
  };
}

export function totalTokens(docs: readonly Pick<ContextDoc, 'tokens'>[]): number {
  return docs.reduce((sum, doc) => sum + doc.tokens, 0);
}

/**
 * AC-8: the clone can be read only when the repository has a clone path and its
 * latest clone job is done. A repository with a path and no job at all (older
 * data) is readable.
 */
export function cloneStateOf(job: CloneJobRef | undefined, clonePath: string | null): CloneState {
  if (!clonePath) return 'clone_missing';
  if (job && job.status !== 'done') return 'clone_missing';
  return 'ok';
}

/** NFR-7: the one log record of a save. Carries no document text. */
export function saveLogRecord(repoId: string, path: string, sizeBytes: number) {
  return { repo_id: repoId, path, size_bytes: sizeBytes };
}

/** AC-34: NUL is refused (400), more than the write cap is refused (413). NUL wins over size. */
export function checkSaveContent(content: string): SaveContentProblem | null {
  if (content.includes('\0')) return { status: 400, message: 'The text contains a NUL character' };
  if (Buffer.byteLength(content, 'utf8') > MAX_SAVE_BYTES) {
    return { status: 413, message: `The text is larger than ${MAX_SAVE_BYTES} bytes` };
  }
  return null;
}
