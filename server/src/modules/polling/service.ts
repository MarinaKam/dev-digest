import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { Logger } from '../_shared/logger.js';

/**
 * Manual refresh of a repo's PR list: new and updated pull requests appear and
 * `head_sha` moves. It never triggers a review. The rows are written by the
 * pulls repository, the single writer of `pull_requests`.
 */
export class PollingService {
  constructor(private container: Container) {}

  async poll(workspaceId: string, repoId: string, log?: Logger): Promise<{ synced: number }> {
    const repo = await this.container.reposRepo.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    const gh = await this.container.github();
    const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
    // One unit: a poll either imports the list and records its time, or neither.
    await this.container.unitOfWork(async (work) => {
      await work.pulls.upsertFromGitHub(workspaceId, repo.id, pulls);
      await work.repos.markPolled(repo.id);
    });
    // Spec 005, rule 12: the list was read, so GitHub access works again. A
    // failed retry must not fail a poll that already succeeded.
    try {
      await this.container.repos.retryCloneIfAccessRestored(workspaceId, repo.id);
    } catch (err) {
      log?.warn({ err }, 'Automatic clone retry after a working poll was not enqueued');
    }
    return { synced: pulls.length };
  }
}
