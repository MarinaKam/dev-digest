import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseList,
  EvalCaseTrial,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
  Finding,
  EvalTrialResult,
  SaveEvalCaseInput,
  StartEvalRunInput,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { loadDiff } from '../_shared/diff-loader.js';
import type { Logger } from '../_shared/logger.js';
import { EVAL_FEED_LIMIT, EVAL_HISTORY_LIMIT, EVAL_RESTART_REASON, EVAL_TRIAL_BUSY_CODE } from './constants.js';
import {
  chooseOutcome,
  coveredLines,
  draftCase,
  endOfRunLog,
  isContentChange,
  mapCase,
  mapRunDetail,
  mapRunSummary,
  mapTrial,
  sliceFile,
  validateCase,
} from './helpers.js';
import { EvalRepository } from './repository.js';
import { errorResult, reviewCase } from './review-case.js';
import { EvalRunExecutor } from './run-executor.js';
import { EvalTrialStore } from './trial-store.js';
import type { CaseTrialEntry, CaseTrialSave, EvalCaseRecord } from './types.js';

const conflict = (code: string, message: string) => new AppError(code, message, 409);

/** The result of loading curated cases (D-P13). */
export interface CuratedLoad {
  added: number;
  skipped: string[];
  dataset_version: number;
}

/**
 * Eval use cases: cases, runs and the dashboard. Every id of a request is
 * resolved in the caller's workspace first (NFR-7). No call here reaches the
 * model or GitHub except a run, which reaches the model through the executor.
 */
export class EvalService {
  private repo: EvalRepository;
  private executor: EvalRunExecutor;
  private trials = new EvalTrialStore();

  constructor(
    private container: Container,
    private logger?: Logger,
  ) {
    this.repo = new EvalRepository(container.db);
    this.executor = new EvalRunExecutor({
      store: this.repo,
      llm: (provider) => container.llm(provider),
      ...(logger ? { logger } : {}),
    });
  }

  // ------------------------------------------------------------ cases

  /** Throws `not_found` when the agent is not in the workspace. */
  async listCases(workspaceId: string, agentId: string): Promise<EvalCaseList> {
    await this.requireAgent(workspaceId, agentId);
    const { datasetVersion, cases } = await this.repo.listCases(workspaceId, agentId);
    const scored = await this.repo.latestScoredRun(workspaceId, agentId);
    return {
      dataset_version: datasetVersion,
      cases: cases.map((c) => mapCase(c, 'agent', chooseOutcome(c, scored))),
    };
  }

  /** Throws `not_found` (agent or `source_finding_id` of another workspace), `eval_case_invalid` (422), `eval_case_name_taken` (409). */
  async createCase(workspaceId: string, agentId: string, input: SaveEvalCaseInput): Promise<EvalCase> {
    await this.requireAgent(workspaceId, agentId);
    if (input.source_finding_id) await this.resolveFinding(workspaceId, input.source_finding_id);
    const { trial_id: trialId, ...caseInput } = input;
    const valid = this.validated(caseInput);
    const res = await this.repo.createCase(workspaceId, agentId, valid, this.usableTrial(workspaceId, agentId, trialId, valid));
    if (res.kind === 'not_found') throw new NotFoundError('Agent not found');
    if (res.kind === 'name_taken') throw conflict('eval_case_name_taken', 'A case with this name exists');
    // A new case is in no run, so only its saved test run can give an outcome.
    return mapCase(res.case, 'agent', chooseOutcome(res.case, null));
  }

  /**
   * Same errors as `createCase`, plus `not_found` for an unknown case. A given
   * `source_finding_id` is resolved only when it differs from the stored one,
   * so a finding deleted since does not block an edit (AC-51).
   */
  async updateCase(workspaceId: string, caseId: string, input: SaveEvalCaseInput): Promise<EvalCase> {
    const existing = await this.requireCase(workspaceId, caseId);
    const { trial_id: trialId, ...caseInput } = input;
    const given = caseInput.source_finding_id;
    if (given && given !== existing.sourceFindingId) await this.resolveFinding(workspaceId, given);
    const valid = this.validated(caseInput);
    const trial = this.usableTrial(workspaceId, existing.ownerId, trialId, valid);
    const res = await this.repo.updateCase(workspaceId, existing.ownerId, caseId, valid, trial);
    if (res.kind === 'not_found') throw new NotFoundError('Case not found');
    if (res.kind === 'name_taken') throw conflict('eval_case_name_taken', 'A case with this name exists');
    const scored = await this.repo.latestScoredRun(workspaceId, existing.ownerId);
    return mapCase(res.case, 'agent', chooseOutcome(res.case, scored));
  }

  /** Throws `not_found`. Past runs keep the case in their snapshot. */
  async deleteCase(workspaceId: string, caseId: string): Promise<void> {
    const existing = await this.requireCase(workspaceId, caseId);
    const res = await this.repo.deleteCase(workspaceId, existing.ownerId, caseId);
    if (res.kind === 'not_found') throw new NotFoundError('Case not found');
  }

  /**
   * Load curated cases into one agent in one transaction (D-P13). Every case is
   * validated first; one invalid case stores nothing. Throws `not_found`,
   * `eval_case_invalid` (422, `details: { field, name }`).
   */
  async loadCurated(workspaceId: string, agentId: string, inputs: EvalCaseInput[]): Promise<CuratedLoad> {
    await this.requireAgent(workspaceId, agentId);
    const valid = inputs.map((input) => this.validated(input, input.name));
    const res = await this.repo.createMany(workspaceId, agentId, valid);
    if (res.kind === 'not_found') throw new NotFoundError('Agent not found');
    return { added: res.added.length, skipped: res.skipped, dataset_version: res.datasetVersion };
  }

  // ------------------------------------------------------------ test run of one case

  /**
   * Check the case by the rules of a save, then review it once in the background
   * with the agent's current prompt, model and skills; nothing is stored (AC-56).
   * Throws `not_found`, `eval_case_invalid` (422), `eval_trial_busy` (409).
   */
  async startTrial(workspaceId: string, agentId: string, input: EvalCaseInput): Promise<EvalCaseTrial> {
    const agent = await this.requireAgent(workspaceId, agentId);
    // `source_finding_id` is not read here, so a case outlives its finding (AC-51); a save checks it.
    const valid = this.validated(input);
    const skills = await this.container.agentsRepo.promptSkills(workspaceId, agentId);
    // No await between the check of the limit and the insert (inside `tryStart`).
    const entry = this.trials.tryStart({ workspaceId, agentId, input: valid, agentVersion: agent.version, model: agent.model });
    if (!entry) throw conflict(EVAL_TRIAL_BUSY_CODE, 'Too many test runs are running; try again shortly');
    const config = {
      system_prompt: agent.systemPrompt,
      strategy: agent.strategy,
      skills: skills.map((s) => ({ name: s.name, version: s.version, description: s.description, body: s.body })),
    };
    void this.executeTrial(entry, agent.provider, config).catch((err) => {
      this.logger?.error({ trial_id: entry.id, err: err instanceof Error ? err.message : String(err) }, 'eval: test run crashed');
    });
    return mapTrial(entry);
  }

  /** Throws `not_found` for an unknown id or one of another workspace. */
  getTrial(workspaceId: string, trialId: string): EvalCaseTrial {
    const entry = this.trials.get(workspaceId, trialId);
    if (!entry) throw new NotFoundError('Test run not found');
    return mapTrial(entry);
  }

  /** Always ends the entry: a provider that is not configured is a result with status `error`. */
  private async executeTrial(
    entry: CaseTrialEntry,
    provider: Parameters<Container['llm']>[0],
    config: Parameters<typeof reviewCase>[0]['config'],
  ): Promise<void> {
    const started = Date.now();
    const snapshotCase = { id: entry.id, name: entry.input.name, input_diff: entry.input.input_diff, input_meta: entry.input.input_meta, expectation: entry.input.expectation };
    let result: EvalTrialResult;
    try {
      const llm = await this.container.llm(provider);
      result = (await reviewCase({ llm, config, model: entry.model, snapshotCase, trial: 1 })).result;
    } catch (err) {
      result = errorResult(snapshotCase, 1, started, err);
    }
    this.trials.finish(entry.id, result);
    this.logger?.info(
      {
        trial_id: entry.id,
        agent_id: entry.agentId,
        status: result.status,
        tokens_in: result.tokens_in,
        tokens_out: result.tokens_out,
        duration_ms: result.duration_ms,
        cost_usd: result.cost_usd,
      },
      'eval: test run finished',
    );
  }

  /**
   * The test run to store with a save, or null (AC-58 to AC-60): it must be in
   * memory, ended, of this workspace and agent, and of the same content.
   */
  private usableTrial(workspaceId: string, agentId: string, trialId: string | null | undefined, valid: EvalCaseInput): CaseTrialSave | null {
    if (!trialId) return null;
    const entry = this.trials.finishedFor(workspaceId, agentId, trialId);
    if (!entry?.result || isContentChange(entry.input, valid)) return null;
    return { started_at: entry.startedAt.toISOString(), agent_version: entry.agentVersion, model: entry.model, result: entry.result };
  }

  // ------------------------------------------------------------ draft

  /**
   * A case drafted from a decided finding; stores nothing (AC-3). Throws, in this
   * order: `not_found` (finding unknown or of another workspace),
   * `finding_not_decided`, `finding_without_agent`, `finding_not_in_diff` (all 409).
   */
  async draft(workspaceId: string, findingId: string): Promise<EvalCaseDraft> {
    const { finding, review, pull } = await this.resolveFinding(workspaceId, findingId);
    const type = finding.acceptedAt ? 'must_find' : finding.dismissedAt ? 'must_not_flag' : null;
    if (!type) throw conflict('finding_not_decided', 'Accept or dismiss the finding first');
    const agent = review.agentId ? await this.container.agentsRepo.getById(workspaceId, review.agentId) : undefined;
    if (!agent) throw conflict('finding_without_agent', 'The review of this finding has no agent');

    const notInDiff = () => conflict('finding_not_in_diff', 'The finding is not in the current diff');
    const repo = await this.container.reviewRepo.getRepo(pull.repoId);
    if (!repo) throw notInDiff();
    let raw: string;
    try {
      raw = (await loadDiff(this.container, pull, repo)).raw;
    } catch {
      throw notInDiff();
    }
    const slice = sliceFile(raw, finding.file);
    if (slice === null) throw notInDiff();
    const covered = new Set(coveredLines(slice, finding.file));
    const low = Math.min(finding.startLine, finding.endLine);
    const high = Math.max(finding.startLine, finding.endLine);
    if (![...covered].some((n) => n >= low && n <= high)) throw notInDiff();

    const asFinding = {
      id: finding.id,
      title: finding.title,
      file: finding.file,
      start_line: finding.startLine,
      end_line: finding.endLine,
      severity: finding.severity as Finding['severity'],
      category: finding.category as Finding['category'],
    };
    return {
      agent_id: agent.id,
      agent_name: agent.name,
      case: draftCase({
        type,
        finding: asFinding,
        diff: slice,
        meta: { title: pull.title, body: pull.body ?? '', head_sha: pull.headSha },
      }),
    };
  }

  // ------------------------------------------------------------ runs

  /**
   * Freeze the agent and its cases, store the run and start it without waiting
   * for it. Throws `not_found`, `eval_no_cases` (409), `eval_run_in_progress` (409).
   */
  async startRun(workspaceId: string, agentId: string, input: StartEvalRunInput): Promise<EvalRunSummary> {
    const agent = await this.requireAgent(workspaceId, agentId);
    const skills = await this.container.agentsRepo.promptSkills(workspaceId, agentId);
    const res = await this.repo.startRun({
      workspaceId,
      agentId,
      agentName: agent.name,
      agentVersion: agent.version,
      provider: agent.provider,
      model: agent.model,
      trials: input.trials,
      config: {
        system_prompt: agent.systemPrompt,
        strategy: agent.strategy,
        skills: skills.map((s) => ({ name: s.name, version: s.version, description: s.description, body: s.body })),
      },
    });
    if (res.kind === 'not_found') throw new NotFoundError('Agent not found');
    if (res.kind === 'no_cases') throw conflict('eval_no_cases', 'The agent has no eval cases');
    if (res.kind === 'in_progress') throw conflict('eval_run_in_progress', 'A run of this agent is in progress');
    const runId = res.run.id;
    void this.executor.execute(runId).catch((err) => {
      this.logger?.error({ run_id: runId, err: err instanceof Error ? err.message : String(err) }, 'eval: run crashed');
    });
    return mapRunSummary(res.run);
  }

  /** Runs of one agent, newest first. Throws `not_found`. */
  async listRuns(workspaceId: string, agentId: string): Promise<EvalRunSummary[]> {
    await this.requireAgent(workspaceId, agentId);
    return (await this.repo.listRuns(workspaceId, agentId, EVAL_HISTORY_LIMIT)).map(mapRunSummary);
  }

  /** One run with its snapshot and results. Throws `not_found`. */
  async getRun(workspaceId: string, runId: string): Promise<EvalRunDetail> {
    const detail = await this.repo.getRun(workspaceId, runId);
    if (!detail) throw new NotFoundError('Run not found');
    return mapRunDetail(detail.run, detail.config, detail.cases, detail.results);
  }

  /** Every agent of the workspace with its latest run of any status, and the newest runs. */
  async dashboard(workspaceId: string): Promise<EvalDashboard> {
    const [agents, latest, recent] = await Promise.all([
      this.container.agentsRepo.list(workspaceId),
      this.repo.latestRunPerAgent(workspaceId),
      this.repo.recentRuns(workspaceId, EVAL_FEED_LIMIT),
    ]);
    const byAgent = new Map(latest.map((r) => [r.agentId, r]));
    return {
      agents: agents.map((a) => {
        const run = byAgent.get(a.id);
        return { id: a.id, name: a.name, model: a.model, latest_run: run ? mapRunSummary(run) : null };
      }),
      recent_runs: recent.map(mapRunSummary),
    };
  }

  /** AC-31: on boot, every run still `running` becomes `failed`. */
  async reapStaleRuns(): Promise<number> {
    const reaped = await this.repo.reapRunningRuns(EVAL_RESTART_REASON);
    for (const { run, answered, failed } of reaped) {
      this.logger?.info(endOfRunLog(run, { answered, failed }), 'eval: run finished');
    }
    return reaped.length;
  }

  // ------------------------------------------------------------ internals

  private async requireAgent(workspaceId: string, agentId: string) {
    const agent = await this.container.agentsRepo.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async requireCase(workspaceId: string, caseId: string): Promise<EvalCaseRecord> {
    const record = await this.repo.getCase(workspaceId, caseId);
    if (!record) throw new NotFoundError('Case not found');
    return record;
  }

  /** `findingContext` is not scoped by workspace: a finding of another one is a 404 (NFR-7). */
  private async resolveFinding(workspaceId: string, findingId: string) {
    const ctx = await this.container.reviewRepo.findingContext(findingId);
    if (!ctx || ctx.pull.workspaceId !== workspaceId) throw new NotFoundError('Finding not found');
    return ctx;
  }

  private validated(input: EvalCaseInput, name?: string): EvalCaseInput {
    const res = validateCase(input);
    if (!res.ok) {
      throw new AppError(
        'eval_case_invalid',
        res.message,
        422,
        name === undefined ? { field: res.field } : { field: res.field, name },
      );
    }
    return res.case;
  }
}
