/**
 * Domain records of the eval module and the store the executor needs. Plain
 * values only: no row type, no ORM type. The repository maps its rows to these.
 */
import type {
  EvalCaseInput,
  EvalExpectation,
  EvalRunConfig,
  EvalRunStatus,
  EvalSnapshotCase,
  EvalTrialResult,
  Provider,
} from '@devdigest/shared';

/** A stored case with the dataset version of its last content change (D-P4). */
export interface EvalCaseRecord {
  id: string;
  ownerId: string;
  name: string;
  inputDiff: string;
  inputMeta: EvalCaseInput['input_meta'];
  expectation: EvalExpectation;
  sourceFindingId: string | null;
  notes: string | null;
  contentVersion: number;
  /** The test run saved with the case, or null (AC-58). */
  lastTrial: SavedCaseTrial | null;
}

/** The test run kept with a case: what the outcome of the case is read from (AC-58). */
export interface SavedCaseTrial {
  /** ISO time the test run started; compared with the start of the latest run. */
  started_at: string;
  agent_version: number;
  model: string;
  /** The case's `contentVersion` right after the save that stored this result. */
  content_version: number;
  result: EvalTrialResult;
}

/** What a save takes over from an ended test run (`content_version` is set by the save). */
export type CaseTrialSave = Omit<SavedCaseTrial, 'content_version'>;

/** A test run of one unsaved case, kept in memory only (AC-56, AC-60). */
export interface CaseTrialEntry {
  id: string;
  workspaceId: string;
  agentId: string;
  /** The validated case that ran; a save compares its content with it (AC-59). */
  input: EvalCaseInput;
  agentVersion: number;
  model: string;
  startedAt: Date;
  /** Set when the run ended; the entry expires from here. */
  finishedAt: Date | null;
  status: 'running' | 'finished';
  result: EvalTrialResult | null;
}

/** The numbers a finished run stores (metrics of "Metrics" in the spec, cost of D-P11). */
export interface EvalRunTotals {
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
}

/** A run without its two snapshots: what a list needs. */
export interface EvalRunRecord extends EvalRunTotals {
  id: string;
  agentId: string;
  agentName: string;
  agentVersion: number;
  provider: Provider;
  model: string;
  datasetVersion: number;
  trials: number;
  status: EvalRunStatus;
  error: string | null;
  startedAt: Date;
  durationMs: number | null;
  trialsFinished: number;
  trialsTotal: number;
  casesTotal: number;
}

/** A run ended by the boot clean-up, with the trial counts its end-of-run log needs (NFR-5). */
export interface ReapedRun {
  run: EvalRunRecord;
  answered: number;
  failed: number;
}

/** The frozen inputs of a run (D-P1), read once when the run starts. */
export interface EvalRunSnapshot {
  runId: string;
  agentId: string;
  provider: Provider;
  model: string;
  trials: number;
  datasetVersion: number;
  config: EvalRunConfig;
  cases: EvalSnapshotCase[];
}

/** What `finishRun` writes: the end state of the run. */
export interface EvalRunFinish extends EvalRunTotals {
  status: EvalRunStatus;
  error: string | null;
  durationMs: number;
}

/** What the executor needs from storage. */
export interface EvalRunStore {
  runSnapshot(runId: string): Promise<EvalRunSnapshot | null>;
  /** False once the run left `running` (for example after a restart). */
  runIsActive(runId: string): Promise<boolean>;
  /** False when the run row is gone or no longer `running`; the executor stops on it (AC-50). */
  saveResult(runId: string, result: EvalTrialResult): Promise<boolean>;
  results(runId: string): Promise<EvalTrialResult[]>;
  finishRun(runId: string, finish: EvalRunFinish): Promise<void>;
}
