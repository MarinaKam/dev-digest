import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  EvalCaseInput,
  EvalRunConfig,
  EvalSnapshotCase,
  EvalTrialResult,
  Provider,
} from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { isContentChange } from './helpers.js';
import type {
  CaseTrialSave,
  EvalCaseRecord,
  SavedCaseTrial,
  EvalRunFinish,
  EvalRunRecord,
  EvalRunSnapshot,
  EvalRunStore,
  ReapedRun,
} from './types.js';

/**
 * Eval data-access. Owns `eval_datasets`, `eval_cases`, `eval_runs` and
 * `eval_run_results`. Every read by a request id is scoped by workspace.
 *
 * Lock order (D-P3): every write of a case set and every run start first
 * ensures the `eval_datasets` row of the agent and locks it with
 * `select ... for update`. Only then do they touch cases or runs. The result
 * writer locks a run row alone and never takes the dataset row, so no two
 * paths take the two locks in opposite orders.
 */

// ---------------------------------------------------------------- results

export interface NotFound {
  kind: 'not_found';
}

export type CaseWriteResult =
  | { kind: 'ok'; case: EvalCaseRecord; datasetVersion: number }
  | { kind: 'name_taken' }
  | NotFound;

export type DeleteCaseResult = { kind: 'ok'; datasetVersion: number } | NotFound;

export type CreateManyResult =
  | { kind: 'ok'; added: EvalCaseRecord[]; skipped: string[]; datasetVersion: number }
  | NotFound;

export type StartRunResult =
  | { kind: 'ok'; run: EvalRunRecord }
  | { kind: 'no_cases' }
  | { kind: 'in_progress' }
  | NotFound;

export interface CaseList {
  datasetVersion: number;
  cases: EvalCaseRecord[];
}

/** What `startRun` freezes besides the cases (D-P1). */
export interface StartRunInput {
  workspaceId: string;
  agentId: string;
  agentName: string;
  agentVersion: number;
  provider: Provider;
  model: string;
  trials: number;
  config: EvalRunConfig;
}

/** The latest `done` or `partial` run of an agent with its stored trials (AC-13). */
export interface ScoredRun {
  run: { id: string; datasetVersion: number; startedAt: Date };
  results: EvalTrialResult[];
}

export interface RunDetailRecord {
  run: EvalRunRecord;
  config: EvalRunConfig;
  cases: EvalSnapshotCase[];
  results: EvalTrialResult[];
}

// ---------------------------------------------------------------- internals

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

function hasPgCode(err: unknown, code: string): boolean {
  const codeOf = (e: unknown) => (e as { code?: unknown } | null)?.code;
  return codeOf(err) === code || codeOf((err as { cause?: unknown } | null)?.cause) === code;
}

const NOT_FOUND: NotFound = { kind: 'not_found' };

const caseColumns = {
  id: t.evalCases.id,
  ownerId: t.evalCases.ownerId,
  name: t.evalCases.name,
  inputDiff: t.evalCases.inputDiff,
  inputMeta: t.evalCases.inputMeta,
  expectation: t.evalCases.expectedOutput,
  sourceFindingId: t.evalCases.sourceFindingId,
  notes: t.evalCases.notes,
  contentVersion: t.evalCases.contentVersion,
  lastTrial: t.evalCases.lastTrial,
};

/** Every column of a run except the two snapshots (D-P1). */
const runColumns = {
  id: t.evalRuns.id,
  agentId: t.evalRuns.agentId,
  agentName: t.evalRuns.agentName,
  agentVersion: t.evalRuns.agentVersion,
  provider: t.evalRuns.provider,
  model: t.evalRuns.model,
  datasetVersion: t.evalRuns.datasetVersion,
  trials: t.evalRuns.trials,
  status: t.evalRuns.status,
  error: t.evalRuns.error,
  startedAt: t.evalRuns.startedAt,
  durationMs: t.evalRuns.durationMs,
  trialsTotal: t.evalRuns.trialsTotal,
  casesTotal: t.evalRuns.casesTotal,
  recall: t.evalRuns.recall,
  precision: t.evalRuns.precision,
  groundingPassRate: t.evalRuns.groundingPassRate,
  findingsKept: t.evalRuns.findingsKept,
  invalidCitations: t.evalRuns.invalidCitations,
  casesPassed: t.evalRuns.casesPassed,
  tokensIn: t.evalRuns.tokensIn,
  tokensOut: t.evalRuns.tokensOut,
  costUsd: t.evalRuns.costUsd,
  costComplete: t.evalRuns.costComplete,
};

const resultColumns = {
  caseId: t.evalRunResults.caseId,
  trial: t.evalRunResults.trial,
  status: t.evalRunResults.status,
  error: t.evalRunResults.error,
  pass: t.evalRunResults.pass,
  kept: t.evalRunResults.kept,
  dropped: t.evalRunResults.dropped,
  durationMs: t.evalRunResults.durationMs,
  tokensIn: t.evalRunResults.tokensIn,
  tokensOut: t.evalRunResults.tokensOut,
  costUsd: t.evalRunResults.costUsd,
};

function toCaseRecord(row: {
  id: string;
  ownerId: string;
  name: string;
  inputDiff: string;
  inputMeta: unknown;
  expectation: unknown;
  sourceFindingId: string | null;
  notes: string | null;
  contentVersion: number;
  lastTrial: unknown;
}): EvalCaseRecord {
  return {
    ...row,
    lastTrial: (row.lastTrial as SavedCaseTrial | null) ?? null,
    inputMeta: row.inputMeta as EvalCaseRecord['inputMeta'],
    expectation: row.expectation as EvalCaseRecord['expectation'],
  };
}

function toCaseInput(record: EvalCaseRecord): EvalCaseInput {
  return {
    name: record.name,
    input_diff: record.inputDiff,
    input_meta: record.inputMeta,
    expectation: record.expectation,
    source_finding_id: record.sourceFindingId,
    notes: record.notes,
  };
}

function toResult(row: {
  caseId: string;
  trial: number;
  status: 'answered' | 'error';
  error: string | null;
  pass: boolean | null;
  kept: unknown;
  dropped: unknown;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}): EvalTrialResult {
  return {
    case_id: row.caseId,
    trial: row.trial,
    status: row.status,
    error: row.error,
    pass: row.pass,
    kept: row.kept as EvalTrialResult['kept'],
    dropped: row.dropped as EvalTrialResult['dropped'],
    duration_ms: row.durationMs,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    cost_usd: row.costUsd,
  };
}

// ---------------------------------------------------------------- repository

export class EvalRepository implements EvalRunStore {
  constructor(private db: DbExecutor) {}

  /**
   * One transaction that holds the dataset row of the agent: the row is created
   * when missing, then locked. `NOT_FOUND` when the agent is not in the workspace.
   */
  private async withDataset<T>(
    workspaceId: string,
    agentId: string,
    fn: (tx: DbExecutor, version: number) => Promise<T>,
  ): Promise<T | NotFound> {
    try {
      return await this.db.transaction(async (tx) => {
        // An agent of another workspace is refused before any row is written.
        const [agent] = await tx
          .select({ id: t.agents.id })
          .from(t.agents)
          .where(and(eq(t.agents.id, agentId), eq(t.agents.workspaceId, workspaceId)));
        if (!agent) return NOT_FOUND;
        await tx
          .insert(t.evalDatasets)
          .values({ agentId, workspaceId, version: 0 })
          .onConflictDoNothing();
        const [row] = await tx
          .select({ version: t.evalDatasets.version })
          .from(t.evalDatasets)
          .where(and(eq(t.evalDatasets.agentId, agentId), eq(t.evalDatasets.workspaceId, workspaceId)))
          .for('update');
        if (!row) return NOT_FOUND;
        return fn(tx, row.version);
      });
    } catch (err) {
      // The agent does not exist: the foreign key of the dataset row refuses it.
      if (hasPgCode(err, FOREIGN_KEY_VIOLATION)) return NOT_FOUND;
      throw err;
    }
  }

  private async setVersion(tx: DbExecutor, agentId: string, version: number): Promise<void> {
    await tx.update(t.evalDatasets).set({ version }).where(eq(t.evalDatasets.agentId, agentId));
  }

  // ------------------------------------------------------------ cases

  /** The cases of the agent, oldest first, with the dataset version (0 when none). */
  async listCases(workspaceId: string, agentId: string): Promise<CaseList> {
    const [dataset] = await this.db
      .select({ version: t.evalDatasets.version })
      .from(t.evalDatasets)
      .where(and(eq(t.evalDatasets.agentId, agentId), eq(t.evalDatasets.workspaceId, workspaceId)));
    const rows = await this.db
      .select(caseColumns)
      .from(t.evalCases)
      .where(this.ownCases(workspaceId, agentId))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return { datasetVersion: dataset?.version ?? 0, cases: rows.map(toCaseRecord) };
  }

  /** A case by id alone; `ownerId` of the record is the agent. */
  async getCase(workspaceId: string, caseId: string): Promise<EvalCaseRecord | null> {
    const [row] = await this.db
      .select(caseColumns)
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.id, caseId),
        ),
      );
    return row ? toCaseRecord(row) : null;
  }

  /** A new case always changes the set, so the version rises by 1. */
  async createCase(
    workspaceId: string,
    agentId: string,
    input: EvalCaseInput,
    trial: CaseTrialSave | null = null,
  ): Promise<CaseWriteResult> {
    try {
      return await this.withDataset(workspaceId, agentId, async (tx, version): Promise<CaseWriteResult> => {
        const next = version + 1;
        const record = await this.insertCase(tx, workspaceId, agentId, input, next, trial);
        await this.setVersion(tx, agentId, next);
        return { kind: 'ok', case: record, datasetVersion: next };
      });
    } catch (err) {
      if (hasPgCode(err, UNIQUE_VIOLATION)) return { kind: 'name_taken' };
      throw err;
    }
  }

  /**
   * Replace every editable field. The version rises only by `isContentChange`
   * (AC-18, AC-19); a save that changes nothing leaves it as it was. An edit
   * never unlinks the source finding: `source_finding_id ?? before` is intended.
   */
  async updateCase(
    workspaceId: string,
    agentId: string,
    caseId: string,
    input: EvalCaseInput,
    trial: CaseTrialSave | null = null,
  ): Promise<CaseWriteResult> {
    try {
      return await this.withDataset(workspaceId, agentId, async (tx, version): Promise<CaseWriteResult> => {
        const [existing] = await tx
          .select(caseColumns)
          .from(t.evalCases)
          .where(and(this.ownCases(workspaceId, agentId), eq(t.evalCases.id, caseId)));
        if (!existing) return NOT_FOUND;
        const before = toCaseRecord(existing);
        const raises = isContentChange(toCaseInput(before), input);
        const next = raises ? version + 1 : version;
        // Two open dialogs: an older test run of the same content does not replace a newer one.
        const older = !raises && !!trial && !!before.lastTrial && trial.started_at < before.lastTrial.started_at;
        const [row] = await tx
          .update(t.evalCases)
          .set({
            name: input.name,
            inputDiff: input.input_diff,
            inputMeta: input.input_meta,
            expectedOutput: input.expectation,
            notes: input.notes ?? null,
            sourceFindingId: input.source_finding_id ?? before.sourceFindingId,
            contentVersion: raises ? next : before.contentVersion,
            // No usable test run: the stored one stays (a content edit outdates it).
            ...(trial && !older ? { lastTrial: { ...trial, content_version: raises ? next : before.contentVersion } } : {}),
          })
          .where(eq(t.evalCases.id, caseId))
          .returning(caseColumns);
        if (!row) return NOT_FOUND;
        if (raises) await this.setVersion(tx, agentId, next);
        return { kind: 'ok', case: toCaseRecord(row), datasetVersion: next };
      });
    } catch (err) {
      if (hasPgCode(err, UNIQUE_VIOLATION)) return { kind: 'name_taken' };
      throw err;
    }
  }

  /** Past runs keep the case in their snapshot: `eval_run_results.case_id` has no foreign key. */
  async deleteCase(workspaceId: string, agentId: string, caseId: string): Promise<DeleteCaseResult> {
    return this.withDataset(workspaceId, agentId, async (tx, version): Promise<DeleteCaseResult> => {
      const removed = await tx
        .delete(t.evalCases)
        .where(and(this.ownCases(workspaceId, agentId), eq(t.evalCases.id, caseId)))
        .returning({ id: t.evalCases.id });
      if (removed.length === 0) return NOT_FOUND;
      await this.setVersion(tx, agentId, version + 1);
      return { kind: 'ok', datasetVersion: version + 1 };
    });
  }

  /**
   * Load many cases in one transaction (D-P13): each added case raises the
   * version by 1, a name that exists (or repeats in the list) is skipped, and
   * an error leaves nothing stored.
   */
  async createMany(workspaceId: string, agentId: string, inputs: EvalCaseInput[]): Promise<CreateManyResult> {
    return this.withDataset(workspaceId, agentId, async (tx, version): Promise<CreateManyResult> => {
      const existing = await tx
        .select({ name: t.evalCases.name })
        .from(t.evalCases)
        .where(this.ownCases(workspaceId, agentId));
      const taken = new Set(existing.map((r) => r.name));
      const added: EvalCaseRecord[] = [];
      const skipped: string[] = [];
      let current = version;
      for (const input of inputs) {
        if (taken.has(input.name)) {
          skipped.push(input.name);
          continue;
        }
        current += 1;
        added.push(await this.insertCase(tx, workspaceId, agentId, input, current));
        taken.add(input.name);
      }
      if (current !== version) await this.setVersion(tx, agentId, current);
      return { kind: 'ok', added, skipped, datasetVersion: current };
    });
  }

  private ownCases(workspaceId: string, agentId: string): SQL | undefined {
    return and(
      eq(t.evalCases.workspaceId, workspaceId),
      eq(t.evalCases.ownerKind, 'agent'),
      eq(t.evalCases.ownerId, agentId),
    );
  }

  private async insertCase(
    tx: DbExecutor,
    workspaceId: string,
    agentId: string,
    input: EvalCaseInput,
    contentVersion: number,
    trial: CaseTrialSave | null = null,
  ): Promise<EvalCaseRecord> {
    const [row] = await tx
      .insert(t.evalCases)
      .values({
        workspaceId,
        ownerKind: 'agent',
        ownerId: agentId,
        name: input.name,
        inputDiff: input.input_diff,
        inputMeta: input.input_meta,
        expectedOutput: input.expectation,
        notes: input.notes ?? null,
        sourceFindingId: input.source_finding_id ?? null,
        contentVersion,
        lastTrial: trial ? { ...trial, content_version: contentVersion } : null,
      })
      .returning(caseColumns);
    if (!row) throw new Error('eval case insert returned no row');
    return toCaseRecord(row);
  }

  // ------------------------------------------------------------ runs

  /**
   * Start a run: lock the dataset row, then read the cases (so no case write
   * lands in between), then store the run with its snapshots as one unit.
   */
  async startRun(input: StartRunInput): Promise<StartRunResult> {
    try {
      return await this.withDataset(input.workspaceId, input.agentId, async (tx, version): Promise<StartRunResult> => {
        const rows = await tx
          .select(caseColumns)
          .from(t.evalCases)
          .where(this.ownCases(input.workspaceId, input.agentId))
          .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
        if (rows.length === 0) return { kind: 'no_cases' };
        const running = await tx
          .select({ id: t.evalRuns.id })
          .from(t.evalRuns)
          .where(and(eq(t.evalRuns.agentId, input.agentId), eq(t.evalRuns.status, 'running')));
        if (running.length > 0) return { kind: 'in_progress' };

        const cases: EvalSnapshotCase[] = rows.map((r) => {
          const c = toCaseRecord(r);
          return {
            id: c.id,
            name: c.name,
            input_diff: c.inputDiff,
            input_meta: c.inputMeta,
            expectation: c.expectation,
          };
        });
        const [run] = await tx
          .insert(t.evalRuns)
          .values({
            workspaceId: input.workspaceId,
            agentId: input.agentId,
            agentName: input.agentName,
            agentVersion: input.agentVersion,
            provider: input.provider,
            model: input.model,
            datasetVersion: version,
            trials: input.trials,
            status: 'running',
            trialsTotal: cases.length * input.trials,
            casesTotal: cases.length,
            configSnapshot: input.config,
            casesSnapshot: cases,
            // The clock of this process, as for a test run: `chooseOutcome` compares the two.
            startedAt: new Date(),
          })
          .returning(runColumns);
        if (!run) throw new Error('eval run insert returned no row');
        return { kind: 'ok', run: this.toRunRecord(run, 0) };
      });
    } catch (err) {
      // The partial index `eval_runs_one_running_idx` backs the lock (AC-26).
      if (hasPgCode(err, UNIQUE_VIOLATION)) return { kind: 'in_progress' };
      throw err;
    }
  }

  async getRun(workspaceId: string, runId: string): Promise<RunDetailRecord | null> {
    const [row] = await this.db
      .select({ ...runColumns, config: t.evalRuns.configSnapshot, cases: t.evalRuns.casesSnapshot })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.workspaceId, workspaceId)));
    if (!row) return null;
    const results = await this.results(runId);
    const { config, cases, ...rest } = row;
    return {
      run: this.toRunRecord(rest, results.length),
      config: config as EvalRunConfig,
      cases: cases as EvalSnapshotCase[],
      results,
    };
  }

  /** Runs of one agent, newest first. */
  async listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunRecord[]> {
    return this.fetchRuns(
      and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.agentId, agentId)),
      limit,
    );
  }

  /** The newest runs of the workspace, for the dashboard feed. */
  async recentRuns(workspaceId: string, limit: number): Promise<EvalRunRecord[]> {
    return this.fetchRuns(eq(t.evalRuns.workspaceId, workspaceId), limit);
  }

  /** The latest run of every agent that has one, in any status. */
  async latestRunPerAgent(workspaceId: string): Promise<EvalRunRecord[]> {
    const ids = await this.db
      .selectDistinctOn([t.evalRuns.agentId], { id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.workspaceId, workspaceId))
      .orderBy(t.evalRuns.agentId, desc(t.evalRuns.startedAt));
    if (ids.length === 0) return [];
    return this.fetchRuns(
      inArray(
        t.evalRuns.id,
        ids.map((r) => r.id),
      ),
    );
  }

  /** The latest `done` or `partial` run of the agent with its trials, or null. */
  async latestScoredRun(workspaceId: string, agentId: string): Promise<ScoredRun | null> {
    const [run] = await this.db
      .select({ id: t.evalRuns.id, datasetVersion: t.evalRuns.datasetVersion, startedAt: t.evalRuns.startedAt })
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, workspaceId),
          eq(t.evalRuns.agentId, agentId),
          inArray(t.evalRuns.status, ['done', 'partial']),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id))
      .limit(1);
    if (!run) return null;
    return { run, results: await this.results(run.id) };
  }

  /** Runs without their snapshots; finished trials come from one grouped count. */
  private async fetchRuns(where: SQL | undefined, limit?: number): Promise<EvalRunRecord[]> {
    const query = this.db
      .select(runColumns)
      .from(t.evalRuns)
      .where(where)
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id));
    const rows = limit === undefined ? await query : await query.limit(limit);
    if (rows.length === 0) return [];
    const counts = await this.db
      .select({ runId: t.evalRunResults.runId, n: sql<number>`count(*)::int` })
      .from(t.evalRunResults)
      .where(
        inArray(
          t.evalRunResults.runId,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(t.evalRunResults.runId);
    const finished = new Map(counts.map((c) => [c.runId, c.n]));
    return rows.map((r) => this.toRunRecord(r, finished.get(r.id) ?? 0));
  }

  private toRunRecord(
    row: {
      id: string;
      agentId: string;
      agentName: string;
      agentVersion: number;
      provider: string;
      model: string;
      datasetVersion: number;
      trials: number;
      status: EvalRunRecord['status'];
      error: string | null;
      startedAt: Date;
      durationMs: number | null;
      trialsTotal: number;
      casesTotal: number;
      recall: number | null;
      precision: number | null;
      groundingPassRate: number | null;
      findingsKept: number;
      invalidCitations: number;
      casesPassed: number;
      tokensIn: number;
      tokensOut: number;
      costUsd: number | null;
      costComplete: boolean;
    },
    trialsFinished: number,
  ): EvalRunRecord {
    return { ...row, provider: row.provider as Provider, trialsFinished };
  }

  // ------------------------------------------------------------ EvalRunStore

  async runSnapshot(runId: string): Promise<EvalRunSnapshot | null> {
    const [row] = await this.db
      .select({
        id: t.evalRuns.id,
        agentId: t.evalRuns.agentId,
        provider: t.evalRuns.provider,
        model: t.evalRuns.model,
        trials: t.evalRuns.trials,
        datasetVersion: t.evalRuns.datasetVersion,
        config: t.evalRuns.configSnapshot,
        cases: t.evalRuns.casesSnapshot,
      })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId));
    if (!row) return null;
    return {
      runId: row.id,
      agentId: row.agentId,
      provider: row.provider as Provider,
      model: row.model,
      trials: row.trials,
      datasetVersion: row.datasetVersion,
      config: row.config as EvalRunConfig,
      cases: row.cases as EvalSnapshotCase[],
    };
  }

  async runIsActive(runId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ status: t.evalRuns.status })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId));
    return row?.status === 'running';
  }

  /**
   * Store a trial only while the run is `running`: the run row is locked, so a
   * restart reaping the run cannot interleave. False when it is gone or ended.
   */
  async saveResult(runId: string, result: EvalTrialResult): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [run] = await tx
        .select({ status: t.evalRuns.status })
        .from(t.evalRuns)
        .where(eq(t.evalRuns.id, runId))
        .for('update');
      if (run?.status !== 'running') return false;
      await tx
        .insert(t.evalRunResults)
        .values({
          runId,
          caseId: result.case_id,
          trial: result.trial,
          status: result.status,
          error: result.error,
          pass: result.pass,
          kept: result.kept,
          dropped: result.dropped,
          durationMs: result.duration_ms,
          tokensIn: result.tokens_in,
          tokensOut: result.tokens_out,
          costUsd: result.cost_usd,
        })
        .onConflictDoNothing();
      return true;
    });
  }

  async results(runId: string): Promise<EvalTrialResult[]> {
    const rows = await this.db
      .select(resultColumns)
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(asc(t.evalRunResults.trial), asc(t.evalRunResults.caseId));
    return rows.map(toResult);
  }

  /** Write the end state, only over a run that is still `running`. */
  async finishRun(runId: string, finish: EvalRunFinish): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({
        status: finish.status,
        error: finish.error,
        durationMs: finish.durationMs,
        recall: finish.recall,
        precision: finish.precision,
        groundingPassRate: finish.groundingPassRate,
        findingsKept: finish.findingsKept,
        invalidCitations: finish.invalidCitations,
        casesPassed: finish.casesPassed,
        tokensIn: finish.tokensIn,
        tokensOut: finish.tokensOut,
        costUsd: finish.costUsd,
        costComplete: finish.costComplete,
      })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  /**
   * AC-31: every run still `running` becomes `failed` with `reason`. Stored
   * results stay; tokens and the known cost are summed from them, the cost is
   * marked incomplete, and no metric is written. Returns each reaped run with
   * its answered and failed trial counts (one grouped count, NFR-5).
   */
  async reapRunningRuns(reason: string): Promise<ReapedRun[]> {
    const runId = sql.raw('"eval_runs"."id"');
    const reaped = await this.db
      .update(t.evalRuns)
      .set({
        status: 'failed',
        error: reason,
        durationMs: sql`least(extract(epoch from now() - "eval_runs"."started_at") * 1000, 2147483647)::int`,
        recall: null,
        precision: null,
        groundingPassRate: null,
        findingsKept: 0,
        invalidCitations: 0,
        casesPassed: 0,
        tokensIn: sql`coalesce((select sum(r.tokens_in) from eval_run_results r where r.run_id = ${runId}), 0)::int`,
        tokensOut: sql`coalesce((select sum(r.tokens_out) from eval_run_results r where r.run_id = ${runId}), 0)::int`,
        costUsd: sql`(select sum(r.cost_usd) from eval_run_results r where r.run_id = ${runId})`,
        costComplete: false,
      })
      .where(eq(t.evalRuns.status, 'running'))
      .returning(runColumns);
    if (reaped.length === 0) return [];
    // A reaped run is `failed`, so `saveResult` no longer adds rows: the counts are final.
    const counts = await this.db
      .select({
        runId: t.evalRunResults.runId,
        answered: sql<number>`(count(*) filter (where ${t.evalRunResults.status} = 'answered'))::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(t.evalRunResults)
      .where(
        inArray(
          t.evalRunResults.runId,
          reaped.map((r) => r.id),
        ),
      )
      .groupBy(t.evalRunResults.runId);
    const byRun = new Map(counts.map((c) => [c.runId, c]));
    return reaped.map((row) => {
      const c = byRun.get(row.id);
      const total = c?.total ?? 0;
      const answered = c?.answered ?? 0;
      return { run: this.toRunRecord(row, total), answered, failed: total - answered };
    });
  }
}
