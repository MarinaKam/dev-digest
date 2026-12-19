/**
 * In-memory state of the test runs of unsaved cases (AC-56, AC-60). The API is
 * a single instance by design, like the review runs. Nothing is stored in the
 * database. No timers: old entries are dropped when the store is used.
 */
import { randomUUID } from 'node:crypto';
import type { EvalCaseInput, EvalTrialResult } from '@devdigest/shared';
import { EVAL_TRIAL_KEEP_FINISHED, EVAL_TRIAL_MAX_RUNNING, EVAL_TRIAL_TTL_MS } from './constants.js';
import type { CaseTrialEntry } from './types.js';

export class EvalTrialStore {
  private entries = new Map<string, CaseTrialEntry>();

  constructor(private now: () => number = Date.now) {}

  /**
   * Registers a running test run, or returns null when the process already runs
   * the most it may. Synchronous on purpose: the check and the insert never
   * have an await between them.
   */
  tryStart(args: {
    workspaceId: string;
    agentId: string;
    input: EvalCaseInput;
    agentVersion: number;
    model: string;
  }): CaseTrialEntry | null {
    this.prune();
    const running = [...this.entries.values()].filter((e) => e.status === 'running').length;
    if (running >= EVAL_TRIAL_MAX_RUNNING) return null;
    const entry: CaseTrialEntry = {
      ...args,
      id: randomUUID(),
      startedAt: new Date(this.now()),
      finishedAt: null,
      status: 'running',
      result: null,
    };
    this.entries.set(entry.id, entry);
    return entry;
  }

  finish(id: string, result: EvalTrialResult): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.set(id, { ...entry, status: 'finished', finishedAt: new Date(this.now()), result });
    this.prune();
  }

  /** The entry of this workspace, or undefined (also for another workspace's id). */
  get(workspaceId: string, id: string): CaseTrialEntry | undefined {
    this.prune();
    const entry = this.entries.get(id);
    return entry && entry.workspaceId === workspaceId ? entry : undefined;
  }

  /** An ended test run of this workspace and agent, or undefined (AC-58, AC-59). */
  finishedFor(workspaceId: string, agentId: string, id: string): CaseTrialEntry | undefined {
    const entry = this.get(workspaceId, id);
    return entry && entry.status === 'finished' && entry.result && entry.agentId === agentId ? entry : undefined;
  }

  private prune(): void {
    const now = this.now();
    const finished: CaseTrialEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.status !== 'finished' || !entry.finishedAt) continue;
      if (now - entry.finishedAt.getTime() > EVAL_TRIAL_TTL_MS) this.entries.delete(entry.id);
      else finished.push(entry);
    }
    finished.sort((a, b) => (a.finishedAt?.getTime() ?? 0) - (b.finishedAt?.getTime() ?? 0));
    for (const entry of finished.slice(0, Math.max(0, finished.length - EVAL_TRIAL_KEEP_FINISHED))) {
      this.entries.delete(entry.id);
    }
  }
}
