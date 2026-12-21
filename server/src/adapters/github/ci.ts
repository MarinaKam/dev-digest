import { Octokit } from 'octokit';
import type { CiFile, RepoRef } from '@devdigest/shared';
import type { CiGitHub, CiRepositoryIdentity, CiWorkflowRun } from '../../modules/ci/ports.js';
import { BadRequestError, ConflictError } from '../../platform/errors.js';

const BRANCH = 'devdigest/ci';
const MARKER = '.devdigest/installation.json';
const WORKFLOW = '.github/workflows/devdigest-review.yml';
const MAX_ARTIFACT_BYTES = 1024 * 1024;
const isMissing = (error: unknown) => typeof error === 'object' && error !== null && 'status' in error && error.status === 404;

/** Separate CI adapter so existing GitHubClient behavior and callers are untouched. */
export class OctokitCiGitHub implements CiGitHub {
  private readonly client: Octokit;
  constructor(token: string, client = new Octokit({ auth: token, request: { timeout: 30_000 } })) {
    this.client = client;
  }

  async repository(repo: RepoRef, signal?: AbortSignal): Promise<CiRepositoryIdentity> {
    try {
      const { data } = await this.client.rest.repos.get({ owner: repo.owner, repo: repo.name, request: { signal } });
      return { id: String(data.id), fullName: data.full_name, defaultBranch: data.default_branch };
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error && (error.status === 404 || error.status === 403)) {
        throw new BadRequestError(`GitHub cannot find ${repo.owner}/${repo.name}, or the DevDigest token has no access to it. Check the name and the token's repository access.`);
      }
      throw error;
    }
  }

  private async write<T>(repo: RepoRef, operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error && (error.status === 403 || error.status === 404)) {
        throw new BadRequestError(`The DevDigest GitHub token cannot write to ${repo.owner}/${repo.name}. Give it Contents, Pull requests and Workflows read and write access, or use Copy files as a zip.`);
      }
      throw error;
    }
  }

  private async branchHead(repo: RepoRef, branch: string): Promise<string | null> {
    try {
      const { data } = await this.client.rest.git.getRef({ owner: repo.owner, repo: repo.name, ref: `heads/${branch}` });
      return data.object.sha;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async managedPaths(repo: RepoRef, sha: string, agentId: string, missingAllowed = false): Promise<string[]> {
    try {
      const { data } = await this.client.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path: MARKER, ref: sha });
      if (Array.isArray(data) || !('content' in data)) throw new Error('No marker');
      const marker: unknown = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
      if (typeof marker !== 'object' || !marker || !('agent_id' in marker) || marker.agent_id !== agentId || !('paths' in marker) || !Array.isArray(marker.paths)) throw new Error('Foreign marker');
      if (!marker.paths.every((path): path is string => typeof path === 'string' && (path.startsWith('.devdigest/') || path === WORKFLOW) && !path.split('/').includes('..'))) throw new Error('Unsafe marker');
      return marker.paths;
    } catch (error) {
      if (missingAllowed && isMissing(error)) return [];
      throw new ConflictError('The devdigest/ci branch is not managed by this agent. Review it manually before retrying.');
    }
  }

  private async commit(repo: RepoRef, files: CiFile[], agentId: string, base: string): Promise<void> {
    const args = { owner: repo.owner, repo: repo.name };
    const git = this.client.rest.git;
    const head = await this.branchHead(repo, BRANCH);
    const parent = head ?? await this.branchHead(repo, base);
    if (!parent) throw new ConflictError('The default branch has no commit.');
    const oldPaths = await this.managedPaths(repo, parent, agentId, !head);
    const { data: parentCommit } = await git.getCommit({ ...args, commit_sha: parent });
    // Reject manual commits on the managed branch, even if they retain the marker.
    if (head && parentCommit.message !== `DevDigest CI: ${agentId}`) throw new ConflictError('Managed branch was edited; reconcile it manually.');
    const paths = new Set(files.map((file) => file.path));
    const { data: currentTree } = await git.getTree({ ...args, tree_sha: parentCommit.tree.sha, recursive: '1' });
    if (currentTree.truncated) throw new ConflictError('Cannot verify managed files in a truncated repository tree.');
    const managed = new Set(oldPaths);
    const collision = currentTree.tree.some((entry) => entry.path && entry.type !== 'tree' &&
      (paths.has(entry.path) || entry.path.startsWith('.devdigest/agents/')) && !managed.has(entry.path));
    if (collision) throw new ConflictError('Existing CI files are not owned by this installation. Review them manually.');
    const { data: tree } = await this.write(repo, () => git.createTree({
      ...args, base_tree: parentCommit.tree.sha,
      tree: [
        ...files.map((file) => ({ path: file.path, mode: '100644' as const, type: 'blob' as const, content: file.contents })),
        ...oldPaths.filter((path) => !paths.has(path)).map((path) => ({ path, mode: '100644' as const, type: 'blob' as const, sha: null })),
      ],
    }));
    if (head && tree.sha === parentCommit.tree.sha) return;
    const { data: commit } = await this.write(repo, () => git.createCommit({ ...args, message: `DevDigest CI: ${agentId}`, tree: tree.sha, parents: [parent] }));
    try {
      if (head) await this.write(repo, () => git.updateRef({ ...args, ref: `heads/${BRANCH}`, sha: commit.sha, force: false }));
      else await this.write(repo, () => git.createRef({ ...args, ref: `refs/heads/${BRANCH}`, sha: commit.sha }));
    } catch (error) {
      if (error instanceof BadRequestError) throw error;
      throw new ConflictError('The installation branch changed concurrently. Refresh Preview and retry; no force push was made.');
    }
  }

  async install(repo: RepoRef, input: { files: CiFile[]; agentId: string }): Promise<{ url: string; number: number }> {
    const identity = await this.repository(repo);
    const args = { owner: repo.owner, repo: repo.name };
    await this.commit(repo, input.files, input.agentId, identity.defaultBranch);
    const { data: prs } = await this.client.rest.pulls.list({ ...args, state: 'open', head: `${repo.owner}:${BRANCH}`, per_page: 10 });
    const existing = prs.find((pr) => pr.base.ref === identity.defaultBranch);
    if (existing) return { url: existing.html_url, number: existing.number };
    try {
      const { data } = await this.write(repo, () => this.client.rest.pulls.create({ ...args, title: 'Add DevDigest CI review', head: BRANCH, base: identity.defaultBranch, body: 'Installs the exported DevDigest agent and bundled runner. Configure OPENROUTER_API_KEY in Actions Secrets and require the DevDigest Review check before merging.' }));
      return { url: data.html_url, number: data.number };
    } catch (error) {
      if (error instanceof BadRequestError) throw error;
      throw new ConflictError('Files are committed on devdigest/ci, but the PR could not be opened. Retry to reuse the branch or open the PR manually.');
    }
  }

  async installationState(repo: RepoRef, number: number, signal?: AbortSignal): Promise<'pending' | 'active' | 'closed'> {
    const { data } = await this.client.rest.pulls.get({ owner: repo.owner, repo: repo.name, pull_number: number, request: { signal } });
    if (data.merged) return 'active';
    return data.state === 'open' ? 'pending' : 'closed';
  }

  async workflowRuns(repo: RepoRef, signal: AbortSignal): Promise<CiWorkflowRun[]> {
    const { data } = await this.client.rest.actions.listWorkflowRuns({ owner: repo.owner, repo: repo.name, workflow_id: 'devdigest-review.yml', event: 'pull_request', per_page: 100, request: { signal } });
    return data.workflow_runs.map((run) => {
      const pr = run.pull_requests?.length === 1 ? run.pull_requests[0] : undefined;
      return {
        id: run.id, attempt: run.run_attempt ?? 1, repositoryId: String(run.repository.id),
        headRepositoryId: run.head_repository ? String(run.head_repository.id) : null,
        event: run.event, path: run.path, sha: run.head_sha, prNumber: pr?.number ?? null,
        headSha: pr?.head.sha ?? null, baseSha: pr?.base.sha ?? null,
        conclusion: run.conclusion, url: run.html_url, createdAt: run.run_started_at ?? run.created_at,
      };
    });
  }

  async configuration(repo: RepoRef, sha: string, signal: AbortSignal): Promise<unknown> {
    const { data } = await this.client.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path: MARKER, ref: sha, request: { signal } });
    if (Array.isArray(data) || !('content' in data) || data.size > 100_000) throw new Error('Missing configuration');
    return JSON.parse(Buffer.from(data.content, 'base64').toString('utf8')) as unknown;
  }

  async artifact(repo: RepoRef, run: CiWorkflowRun, signal: AbortSignal): Promise<Uint8Array | null> {
    const args = { owner: repo.owner, repo: repo.name, request: { signal } };
    const { data } = await this.client.rest.actions.listWorkflowRunArtifacts({ ...args, run_id: run.id, per_page: 100 });
    const matches = data.artifacts.filter((artifact) => artifact.name === 'devdigest-result' && !artifact.expired &&
      artifact.workflow_run?.id === run.id && artifact.workflow_run.head_sha === run.sha &&
      String(artifact.workflow_run.repository_id) === run.repositoryId &&
      Date.parse(artifact.created_at ?? '') >= Date.parse(run.createdAt));
    const artifact = matches[0];
    if (matches.length !== 1 || !artifact || artifact.size_in_bytes > MAX_ARTIFACT_BYTES) return null;
    const response = await this.client.rest.actions.downloadArtifact({ ...args, artifact_id: artifact.id, archive_format: 'zip' });
    const bytes = new Uint8Array(response.data as ArrayBuffer);
    return bytes.byteLength <= MAX_ARTIFACT_BYTES ? bytes : null;
  }
}
