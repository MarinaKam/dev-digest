import type { ContextDoc, ContextDocContent, ProjectContextList } from '@devdigest/shared';
import { CLONE_JOB_KIND } from '../_shared/job-kinds.js';
import { compileContextGlobs, isSafeContextPath, type ContextPathMatcher } from '../_shared/context-paths.js';
import { walkContextDocs, writeCloneDocAtomic } from '../../platform/clone-docs.js';
import { readCloneFile } from '../../platform/clone-files.js';
import type { Container } from '../../platform/container.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError } from '../../platform/errors.js';
import { MAX_LISTED_DOCS, TOKEN_CACHE_MAX_ENTRIES, TOKEN_READ_CONCURRENCY } from './constants.js';
import { checkSaveContent, cloneStateOf, saveLogRecord, toContextDoc, totalTokens } from './helpers.js';
import { ProjectContextRepository } from './repository.js';
import type { ListedDoc, RepoRef } from './types.js';

/** The logger of the request pipeline, as far as a save needs it. */
export interface SaveLogger {
  info(record: object, message: string): void;
}

/**
 * Project Context: list, read and save the documents of a repository's clone.
 * It calls no git, enqueues no job and calls no model (AC-9, AC-35).
 */
export class ProjectContextService {
  private repo: ProjectContextRepository;
  private matcher: ContextPathMatcher;
  /** REC3: tokens by clone path, document path, size and mtime; a changed file misses. */
  private tokenCache = new Map<string, number>();

  constructor(
    private container: Container,
    private logger: SaveLogger,
  ) {
    this.repo = new ProjectContextRepository(container.db);
    this.matcher = compileContextGlobs(container.config.projectContextGlobs);
  }

  async list(workspaceId: string, repoId: string): Promise<ProjectContextList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const globs = this.container.config.projectContextGlobs;
    const clonePath = await this.readableClone(workspaceId, repo);
    if (!clonePath) return { state: 'clone_missing', globs, docs: [], limited: false, total_tokens: 0 };

    let walked: { docs: ListedDoc[]; limited: boolean };
    try {
      walked = await walkContextDocs(clonePath, this.matcher, MAX_LISTED_DOCS);
    } catch {
      // The clone folder is gone or unreadable: the same state as no clone.
      return { state: 'clone_missing', globs, docs: [], limited: false, total_tokens: 0 };
    }
    const [used, tokens] = await Promise.all([
      this.repo.usedByAgents(workspaceId),
      this.tokensOf(clonePath, walked.docs),
    ]);
    const docs = walked.docs.map((doc, i) => toContextDoc(doc, tokens[i] ?? 0, used.get(doc.path) ?? 0));
    return { state: 'ok', globs, docs, limited: walked.limited, total_tokens: totalTokens(docs) };
  }

  async getFile(workspaceId: string, repoId: string, path: string): Promise<ContextDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    this.requireSafePath(path);
    const { clonePath, listed } = await this.requireListed(workspaceId, repo, path);
    let content: string;
    try {
      content = await readCloneFile(clonePath, path);
    } catch {
      throw new NotFoundError('Document not found');
    }
    const used = await this.repo.usedByAgents(workspaceId);
    return { ...toContextDoc(listed, this.container.tokenizer.count(content), used.get(path) ?? 0), content };
  }

  async save(workspaceId: string, repoId: string, path: string, content: string): Promise<ContextDoc> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const problem = checkSaveContent(content);
    if (problem?.status === 413) throw new PayloadTooLargeError(problem.message);
    if (problem) throw new BadRequestError(problem.message);
    this.requireSafePath(path);
    const { clonePath } = await this.requireListed(workspaceId, repo, path);
    try {
      await writeCloneDocAtomic(clonePath, path, content);
    } catch (err) {
      // The writer throws a plain Error for a refusal (no errno `code`) and a
      // Node error with a `code` for an I/O failure. The target vanishing
      // between the listing and the write is a 404 (EC-20); other I/O failures
      // are not the caller's fault and surface as a 500.
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') throw new NotFoundError('Document not found');
      if (typeof code === 'string') throw err;
      throw new BadRequestError('The document cannot be saved');
    }
    const sizeBytes = Buffer.byteLength(content, 'utf8');
    this.logger.info(saveLogRecord(repo.id, path, sizeBytes), 'project context document saved');
    const used = await this.repo.usedByAgents(workspaceId);
    return toContextDoc({ path, sizeBytes }, this.container.tokenizer.count(content), used.get(path) ?? 0);
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRef> {
    const repo = await this.container.reposRepo.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  /** The clone folder when the repository's latest clone job is done, else `null` (AC-8). */
  private async readableClone(workspaceId: string, repo: RepoRef): Promise<string | null> {
    const jobs = await this.container.jobsRepo.latestByRepo(workspaceId, CLONE_JOB_KIND);
    const job = jobs.find((j) => j.repoId === repo.id);
    return cloneStateOf(job, repo.clonePath) === 'ok' ? repo.clonePath : null;
  }

  /** AC-33: the text rules and the globs; a path that fails them is a 400. */
  private requireSafePath(path: string): void {
    if (!isSafeContextPath(path) || !this.matcher(path)) {
      throw new BadRequestError('Not a project context document path');
    }
  }

  /** AC-33: the path must be a document of a fresh listing, else 404. */
  private async requireListed(
    workspaceId: string,
    repo: RepoRef,
    path: string,
  ): Promise<{ clonePath: string; listed: ListedDoc }> {
    const clonePath = await this.readableClone(workspaceId, repo);
    if (!clonePath) throw new NotFoundError('Document not found');
    let listed: ListedDoc | undefined;
    try {
      listed = (await walkContextDocs(clonePath, this.matcher, MAX_LISTED_DOCS)).docs.find((d) => d.path === path);
    } catch {
      listed = undefined;
    }
    if (!listed) throw new NotFoundError('Document not found');
    return { clonePath, listed };
  }

  /** Tokens of each document, in order. A document that cannot be read counts 0. */
  private async tokensOf(clonePath: string, docs: readonly ListedDoc[]): Promise<number[]> {
    const out: number[] = new Array(docs.length).fill(0);
    for (let start = 0; start < docs.length; start += TOKEN_READ_CONCURRENCY) {
      const batch = docs.slice(start, start + TOKEN_READ_CONCURRENCY);
      await Promise.all(
        batch.map(async (doc, i) => {
          const key = `${clonePath}\0${doc.path}\0${doc.sizeBytes}\0${doc.mtimeMs}`;
          const cached = this.tokenCache.get(key);
          if (cached !== undefined) {
            out[start + i] = cached;
            return;
          }
          try {
            const count = this.container.tokenizer.count(await readCloneFile(clonePath, doc.path));
            if (this.tokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) this.tokenCache.clear();
            this.tokenCache.set(key, count);
            out[start + i] = count;
          } catch {
            out[start + i] = 0;
          }
        }),
      );
    }
    return out;
  }
}
