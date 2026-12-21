import { createHash } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import type { Intent, PromptAssembly, Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import {
  reviewPullRequest,
  countBlockers,
  renderSkillBlock,
  sliceDiff,
  type PromptSkill,
  type PromptAssembledEvent,
} from '@devdigest/reviewer-core';
import { redactSecrets } from '../_shared/redact.js';
import { RunLogger } from '../../platform/run-logger.js';
import type { ReviewRepository } from './repository.js';
import type {
  FindingRecord,
  ReviewAgent,
  ReviewRecord,
  ReviewedPull,
  ReviewedRepo,
} from './types.js';
import { REVIEW_STRATEGY } from './constants.js';
import { supersededRunEnd, taskLine, usageOfFailure } from './helpers.js';
import { stat } from 'node:fs/promises';
import { readCloneDocStrict } from '../../platform/clone-docs.js';
import { loadProjectContext } from './project-context.js';
import { loadDiff } from '../_shared/diff-loader.js';
import type { Logger } from '../_shared/logger.js';

/**
 * A step that calls outside the process (provider SDK, git) passes its promise
 * through here, so the error message that later reaches `agent_runs.error`,
 * the trace and the pino `err` field is clean. (RunLogger already redacts the
 * Live Log line itself.) The message is rewritten on the same error object, so
 * its class, status, stack and cause survive for any `instanceof` check above.
 */
async function redactRejection<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof Error) err.message = redactSecrets(err.message);
    throw err;
  }
}

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/**
 * Thrown when a run's result arrives after its row stopped being `running`
 * (cancelled, reaped by another API process, or deleted). The row's current
 * state decides how the run ends: see `supersededRunEnd`.
 */
export class RunSupersededError extends Error {
  constructor() {
    super('Run is no longer running');
    this.name = 'RunSupersededError';
  }
}

export type { Logger } from '../_shared/logger.js';

/** Short sha256 prefix of a prompt section: enough to compare two assemblies, not to read one. */
function sectionFingerprint(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

/** True when the path is a folder on disk. */
async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** 950 → "950", 12_400 → "12.4k". */
function formatTokens(n: number): string {
  return n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRecord;
  findings: FindingRecord[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService; behaviour unchanged). Loads the diff + intent once, then
 * map-reduces each agent, streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces each agent, streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: ReviewedPull,
    repo: ReviewedRepo,
    jobs: { agent: ReviewAgent; runId: string }[],
    logger?: Logger,
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (msg: string) => {
      for (const { runId, agent } of jobs) {
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => redactRejection(loadDiff(this.container, pull, repo)), {
        kind: 'tool',
      });
    } catch (err) {
      const reason = redactSecrets((err as Error).message);
      runLog.error(`Failed to load PR diff: ${reason}`);
      await failAll(`Failed to load PR diff: ${reason}`);
      return;
    }
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // Once per run, shared by every agent. Never throws: on failure it logs and
    // the runs go on without an intent.
    const intent = await this.container.intent.ensureForRun(
      workspaceId,
      pull,
      repo,
      diff,
      runLog,
      // The shared classification belongs to every queued run; the first one names it.
      jobs[0]?.runId ?? pull.id,
    );

    await Promise.allSettled(jobs.map(async ({ agent, runId }) => {
      const agentStart = Date.now();
      logger?.info(
        { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
        `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
      );
      try {
        const outcome = await this.runOneAgent(
          workspaceId,
          pull,
          repo,
          diff,
          intent,
          agent,
          runId,
          runLog,
          logger,
        );
        logger?.info(
          {
            runId,
            agent: agent.name,
            findings: outcome.findings.length,
            grounding: outcome.grounding,
            durationMs: Date.now() - agentStart,
          },
          `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
        );
      } catch (err) {
        // runOneAgent already persisted the failure/cancel (status + error +
        // trace) and completed the bus; here we only log at the run level.
        const cancelled = err instanceof RunCancelledError;
        const superseded = err instanceof RunSupersededError;
        logger?.[cancelled || superseded ? 'info' : 'error'](
          { runId, agent: agent.name, err: redactSecrets((err as Error).message), durationMs: Date.now() - agentStart },
          `review: agent "${agent.name}" ${cancelled ? 'cancelled' : superseded ? 'result discarded' : 'failed'}`,
        );
      }
    }));
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: ReviewedPull,
    repo: ReviewedRepo,
    diff: UnifiedDiff,
    intent: Intent | undefined,
    agent: ReviewAgent,
    runId: string,
    parentLog: RunLogger,
    logger?: Logger,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    // Set once the outcome is committed; from then on the run is `done`.
    let committed: RunOutcome | undefined;
    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => redactRejection(this.container.llm(agent.provider as Provider)),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // Skills: the agent's enabled linked skills, in link order. Empty → the
      // prompt is exactly what it was before skills existed.
      const skills = await this.agents.promptSkills(workspaceId, agent.id);
      const skillsTokens = this.logSkills(skills, runLog);

      // Project context: documents attached to the agent and its skills, read
      // from the clone. No attachment → no section, no rule, no log line.
      const projectContext = await loadProjectContext({
        clonePath: repo.clonePath,
        paths: await this.agents.promptContextPaths(workspaceId, agent.id),
        read: readCloneDocStrict,
        cloneExists: isDirectory,
        countTokens: (text) => this.container.tokenizer.count(text),
        runLog,
      });

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        ...(intent ? { intent } : {}),
        ...(skills.length > 0 ? { skills } : {}),
        ...(projectContext.specs.length > 0 ? { specs: projectContext.specs } : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        // Section sizes and (verbose only) hashes are measured inside the engine,
        // so no section text reaches this file or the logs.
        measure: {
          countTokens: (text) => this.container.tokenizer.count(text),
          ...(this.container.config.promptLogVerbose ? { fingerprint: sectionFingerprint } : {}),
        },
        onPromptAssembled: (e) => this.logPrompt(e, { runId, pull, agent, diff }, runLog, logger),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, grounding } = outcome;
      const promptAssembly = this.withSpecsTokens(
        this.withSkillTokens(outcome.assembly, skillsTokens),
        projectContext.tokens,
      );
      // null = the price is unknown; 0 = a free model. Keep them apart (`??`).
      const costUsd = outcome.costUsd ?? null;
      // Same rule for reasoning tokens: null = the provider never reported them.
      const reasoningTokens = outcome.reasoningTokens ?? null;
      runLog.info(
        `usage: in=${tokensIn} out=${tokensOut} cost=${costUsd == null ? 'unknown' : `$${costUsd}`} reasoning=${reasoningTokens ?? 'unknown'}`,
      );

      const keptFindings = outcome.review.findings;

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Persist the outcome as ONE unit ----------------------------------
      // The review, its findings, the reviewed commit and the run's `done`
      // status are committed together. If any of them cannot be stored, none
      // is, and the catch below records the run as failed.
      const stored = await this.container.unitOfWork(async (work) => {
        const review = await work.reviews.insertReview({
          workspaceId,
          prId: pull.id,
          agentId: agent.id,
          runId,
          kind: 'review',
          verdict: outcome.review.verdict,
          summary: outcome.review.summary,
          score: outcome.review.score,
          model: agent.model,
        });
        const findingRows = await work.reviews.insertFindings(review.id, keptFindings);
        // Mark the commit this review ran against so the PR list can tell
        // reviewed / needs-review (head moved) / stale apart.
        await work.pulls.markReviewed(pull.id, pull.headSha);
        // Observability: the agent_runs row. `done` is written only over a
        // run that is still running; otherwise the unit is rolled back.
        const completed = await work.reviews.completeAgentRun(runId, {
          status: 'done',
          durationMs,
          tokensIn,
          tokensOut,
          costUsd,
          findingsCount: findingRows.length,
          grounding,
          score: outcome.review.score,
          blockers,
          error: null,
        });
        // Cancelled, reaped or deleted while the model was answering: its
        // review must not be stored. Which of the three it was is decided
        // after the rollback, from the row as it is now.
        if (!completed) throw new RunSupersededError();
        return { review, findingRows };
      });
      const { review, findingRows } = stored;
      committed = { review, findings: findingRows, grounding, raw: outcome.review };
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // ---- Observability: ONE run_traces document ---------------------------
      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          cost_usd: costUsd,
          findings: findingRows.length,
          grounding,
        },
        prompt_assembly: promptAssembly,
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: outcome.raw,
        memory_pulled: [],
        specs_read: projectContext.specsRead,
        ...(projectContext.missing.length > 0 ? { specs_missing: projectContext.missing } : {}),
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; storing the trace');
      await this.repo.saveRunTrace(runId, trace);
      this.container.runBus.complete(runId);
      return committed;
    } catch (err) {
      if (committed) {
        // The outcome is stored as `done`. Whatever failed after the commit
        // (the trace, a log subscriber) must not mark the run failed while its
        // review exists.
        try {
          runLog.error(`Run is stored, but a later step failed: ${redactSecrets((err as Error).message)}`);
        } finally {
          this.container.runBus.complete(runId);
        }
        return committed;
      }
      if (err instanceof RunSupersededError) {
        const end = supersededRunEnd(await this.repo.getRunState(workspaceId, runId).catch(() => null));
        if (end.kind === 'discarded') {
          // The row already says how the run ended (or is gone): keep its
          // status and error, and only add what ran to its trace.
          runLog.error(end.message);
          if (end.rowExists) {
            await this.repo
              .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start))
              .catch(() => undefined);
          }
          this.container.runBus.complete(runId);
          throw err;
        }
      }
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError || err instanceof RunSupersededError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : redactSecrets((err as Error).message);
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      // Model calls already paid for (answered chunks, a schema-failed call).
      const usage = usageOfFailure(err);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: usage?.tokensIn ?? 0,
          tokensOut: usage?.tokensOut ?? 0,
          costUsd: usage?.costUsd ?? null,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      await this.repo
        .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start, usage))
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${redactSecrets((err as Error).message)}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${redactSecrets((err as Error).message)}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * Log which skills, at which version, go into the prompt, before the model
   * is called, so the live log shows them while the run is in progress. The
   * blocks are rendered by the same function the prompt uses, so the count
   * matches the trace's `skills_tokens`.
   */
  private logSkills(skills: PromptSkill[], runLog: RunLogger): number | null {
    if (skills.length === 0) return null;
    const tokens = this.container.tokenizer.count(skills.map(renderSkillBlock).join('\n\n'));
    const names = skills.map((s) => `${s.name}@v${s.version}`).join(', ');
    runLog.info(`skills: ${skills.length} attached (${names}), ${tokens} tokens`);
    return tokens;
  }

  /**
   * One structured `prompt: assembled` record per model call, plus one
   * count-only Live Log line. Only descriptors are written: section names,
   * sources, sizes and, in verbose mode, diff file paths with sizes and a short
   * hash per section. Never any section text.
   */
  private logPrompt(
    e: PromptAssembledEvent,
    ctx: { runId: string; pull: ReviewedPull; agent: ReviewAgent; diff: UnifiedDiff },
    runLog: RunLogger,
    logger?: Logger,
  ): void {
    const { runId, pull, agent, diff } = ctx;
    const model = `${agent.provider}/${agent.model}`;
    const sections = e.sections.map((s) => ({
      name: s.name,
      source: s.source,
      chars: s.chars,
      tokens: s.tokens ?? null,
      ...(s.hash ? { hash: s.hash } : {}),
    }));
    const totals = {
      sections: sections.length,
      chars: sections.reduce((n, s) => n + s.chars, 0),
      tokens: e.sections.reduce((n, s) => n + (s.tokens ?? 0), 0),
    };
    const verbose = this.container.config.promptLogVerbose;
    const diffFiles = verbose
      ? (e.mode === 'map-reduce' ? [e.chunk] : diff.files.map((f) => f.path)).map((path) => ({
          path,
          chars: sliceDiff(diff, path).length,
        }))
      : undefined;
    logger?.info(
      {
        correlationId: runId,
        runId,
        prId: pull.id,
        agentId: agent.id,
        agent: agent.name,
        provider: agent.provider,
        model: agent.model,
        mode: e.mode,
        ...(verbose ? { chunk: e.chunk } : {}),
        chunkIndex: e.index,
        chunkCount: e.total,
        sections,
        totals,
        ...(diffFiles ? { diffFiles } : {}),
      },
      'prompt: assembled',
    );
    const chunkNote = e.total > 1 ? `, chunk ${e.index + 1}/${e.total}` : '';
    runLog.info(
      `Prompt: ${totals.sections} sections, ~${formatTokens(totals.tokens)} tokens (model ${model})${chunkNote}`,
    );
  }

  /** Put the skills block's token count, counted before the call, on the trace. */
  private withSkillTokens(assembly: PromptAssembly, skillsTokens: number | null): PromptAssembly {
    if (skillsTokens === null || !assembly.skills) return assembly;
    return { ...assembly, skills_tokens: skillsTokens };
  }

  /** Put the project-context section's token count, counted before the call, on the trace. */
  private withSpecsTokens(assembly: PromptAssembly, specsTokens: number | null): PromptAssembly {
    if (specsTokens === null || !assembly.specs) return assembly;
    return { ...assembly, specs_tokens: specsTokens };
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: ReviewedPull,
    agent: ReviewAgent,
    grounding: string,
    durationMs = 0,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null } | null = null,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: {
        duration_ms: durationMs,
        tokens_in: usage?.tokensIn ?? 0,
        tokens_out: usage?.tokensOut ?? 0,
        cost_usd: usage?.costUsd ?? null,
        findings: 0,
        grounding,
      },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
