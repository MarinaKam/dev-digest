import type { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { Logger } from '../_shared/logger.js';
import { UNKNOWN_LIMITS } from './constants.js';
import { indexVerdict, toBlastRadius, toHistoryItems } from './helpers.js';
import { BlastRepository } from './repository.js';
import type { BlastIndexInfo, BlastSource, IndexVerdict } from './types.js';

const EMPTY_SOURCE: BlastSource = {
  changedSymbols: [],
  callers: [],
  limits: UNKNOWN_LIMITS,
};

/**
 * Blast radius of a pull request: reads the ready index through the repo-intel
 * facade once (no clone fallback, no re-parse) and maps it. Code only, no model.
 */
export class BlastService {
  private repo: BlastRepository;

  constructor(private container: Container) {
    this.repo = new BlastRepository(container.db);
  }

  async get(workspaceId: string, prId: string, log?: Logger): Promise<BlastRadius> {
    const started = Date.now();
    const pull = await this.repo.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const paths = await this.repo.listChangedPaths(workspaceId, pull.id);
    const history = toHistoryItems(await this.repo.listPriorPulls(workspaceId, pull, paths));

    let source: BlastSource = EMPTY_SOURCE;
    let info: BlastIndexInfo = { status: 'degraded', lastIndexedSha: '' };
    let verdict: IndexVerdict;
    try {
      // The facade reads the Postgres index; `allowFallback: false` keeps it from re-parsing the clone.
      source = await this.container.repoIntel.getBlastRadius(pull.repoId, paths, {
        allowFallback: false,
      });
      info = await this.container.repoIntel.getIndexState(pull.repoId);
      verdict = indexVerdict(info);
    } catch (err) {
      // A DB error inside the facade must degrade the answer, not fail the request.
      source = EMPTY_SOURCE;
      verdict = { degraded: true, reason: 'read_error' };
      log?.warn(
        { pr_id: pull.id, repo_id: pull.repoId, err: err instanceof Error ? err.message : String(err) },
        'blast radius: index read failed',
      );
    }

    const result = toBlastRadius({ source, verdict, info, history });
    log?.info(
      {
        pr_id: pull.id,
        repo_id: pull.repoId,
        source: 'repo-intel-index',
        reparsed: false,
        files: paths.length,
        index_status: result.index_status,
        indexed_sha: result.indexed_sha,
        degraded: result.degraded,
        reason: result.reason,
        symbols: result.changed_symbols.length,
        callers: source.callers.length,
        duration_ms: Date.now() - started,
      },
      'blast radius read from the ready index (no re-parse)',
    );
    return result;
  }
}
