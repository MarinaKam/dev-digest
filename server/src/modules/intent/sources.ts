import type { Container } from '../../platform/container.js';
import { MAX_SOURCE_BYTES, MAX_SOURCES_BYTES } from './constants.js';
import type { LinkedRef, ResolvedSource } from './types.js';

const REASON_BUDGET = 'total context size limit reached';
const REASON_ISSUE = 'could not be fetched from GitHub';
const REASON_NOT_IN_CLONE = 'not found in the repository clone';
const REASON_EMPTY = 'empty';

/** Cut `text` to at most `maxBytes` bytes of UTF-8. */
function capBytes(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  return buf.length <= maxBytes ? text : buf.subarray(0, maxBytes).toString('utf8');
}

function unavailable(ref: LinkedRef, reason: string): ResolvedSource {
  return { kind: ref.kind, ref: ref.ref, status: 'unavailable', reason, bytes: null };
}

/**
 * Turn parsed references into sources. A reference with `skipReason` is only
 * recorded, never fetched (external URLs, other repositories, unsafe paths, over
 * the limit).
 * GitHub items go through the GitHub client, repo files through `git.readFile`
 * (the symlink-guarded clone read). Every failure becomes an `unavailable`
 * source with a fixed reason: error text and fetched content are never logged
 * or copied into the reason.
 */
export async function resolveSources(
  container: Container,
  repo: { owner: string; name: string },
  refs: LinkedRef[],
): Promise<ResolvedSource[]> {
  const out: ResolvedSource[] = [];
  let remaining = MAX_SOURCES_BYTES;

  for (const ref of refs) {
    if (ref.skipReason !== null) {
      out.push(unavailable(ref, ref.skipReason));
      continue;
    }
    if (remaining <= 0) {
      out.push(unavailable(ref, REASON_BUDGET));
      continue;
    }

    let raw: string | undefined;
    let failure = REASON_NOT_IN_CLONE;
    try {
      if (ref.kind === 'github_issue' && ref.number !== undefined) {
        failure = REASON_ISSUE;
        // Always the PR's own repository: a link must not choose what the
        // workspace's token reads.
        const gh = await container.github();
        const issue = await gh.getIssue({ owner: repo.owner, name: repo.name }, ref.number);
        raw = `${issue.title}\n\n${issue.body ?? ''}`.trim();
      } else if (ref.kind === 'repo_file' && ref.path) {
        raw = await container.git.readFile({ owner: repo.owner, name: repo.name }, ref.path);
      }
    } catch {
      out.push(unavailable(ref, failure));
      continue;
    }

    if (raw === undefined) {
      out.push(unavailable(ref, failure));
      continue;
    }
    const text = capBytes(raw, Math.min(MAX_SOURCE_BYTES, remaining));
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes === 0) {
      out.push(unavailable(ref, REASON_EMPTY));
      continue;
    }
    remaining -= bytes;
    out.push({ kind: ref.kind, ref: ref.ref, status: 'used', reason: null, bytes, text });
  }
  return out;
}
