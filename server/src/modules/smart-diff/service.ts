import type { SmartDiff } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { buildSmartDiff, findingLinesByPath } from './helpers.js';
import { SmartDiffRepository } from './repository.js';

/**
 * Smart Diff: groups the files of a pull request by role and marks the lines
 * that carry a current finding. Code only, no model call.
 */
export class SmartDiffService {
  private repo: SmartDiffRepository;

  constructor(container: Container) {
    this.repo = new SmartDiffRepository(container.db);
  }

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const pull = await this.repo.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const [files, lines] = await Promise.all([
      this.repo.listFiles(workspaceId, pull.id),
      this.repo.listFindingLines(workspaceId, pull.id),
    ]);
    return buildSmartDiff(files, findingLinesByPath(lines));
  }
}
