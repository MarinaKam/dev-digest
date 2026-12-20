import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { now } from './_shared';
import { agents } from './agents';
import { workspaces } from './core';
import { pullRequests } from './pulls';

// ============================================================ Eval / Conformance / Compose

/** One row per agent: the version of its case set, and the row the writers lock. */
export const evalDatasets = pgTable('eval_datasets', {
  agentId: uuid('agent_id')
    .primaryKey()
    .references(() => agents.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(0),
});

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    // Only agents own cases today; a skill owner would need its own column.
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    inputDiff: text('input_diff').notNull(),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta').notNull(),
    // The typed expectation (`EvalExpectation`).
    expectedOutput: jsonb('expected_output').notNull(),
    notes: text('notes'),
    // No FK: a case outlives the finding it was made from.
    sourceFindingId: uuid('source_finding_id'),
    // Dataset version at the last change of the case's content.
    contentVersion: integer('content_version').notNull(),
    // The test run saved with the case (`SavedCaseTrial`); null when there was none.
    lastTrial: jsonb('last_trial'),
    createdAt: now(),
  },
  (t) => ({ ownerNameUq: uniqueIndex('eval_cases_owner_name_uq').on(t.ownerKind, t.ownerId, t.name) }),
);

/** One row per run of an agent over its whole case set, with the frozen inputs. */
export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    agentName: text('agent_name').notNull(),
    agentVersion: integer('agent_version').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    datasetVersion: integer('dataset_version').notNull(),
    trials: integer('trials').notNull(),
    status: text('status', { enum: ['running', 'done', 'partial', 'failed'] }).notNull(),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    durationMs: integer('duration_ms'),
    trialsTotal: integer('trials_total').notNull(),
    casesTotal: integer('cases_total').notNull(),
    configSnapshot: jsonb('config_snapshot').notNull(),
    casesSnapshot: jsonb('cases_snapshot').notNull(),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    groundingPassRate: doublePrecision('grounding_pass_rate'),
    findingsKept: integer('findings_kept').notNull().default(0),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    casesPassed: integer('cases_passed').notNull().default(0),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    // NULL = no cost data, 0 = a free model. Never merge the two.
    costUsd: doublePrecision('cost_usd'),
    costComplete: boolean('cost_complete').notNull().default(true),
  },
  (t) => ({
    agentStartedIdx: index('eval_runs_agent_started_idx').on(t.agentId, t.startedAt),
    workspaceStartedIdx: index('eval_runs_workspace_started_idx').on(t.workspaceId, t.startedAt),
    oneRunningIdx: uniqueIndex('eval_runs_one_running_idx')
      .on(t.agentId)
      .where(sql`${t.status} = 'running'`),
  }),
);

/** One row per case and trial of a run. */
export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    // No FK: deleting a case leaves past runs unchanged.
    caseId: uuid('case_id').notNull(),
    trial: integer('trial').notNull(),
    status: text('status', { enum: ['answered', 'error'] }).notNull(),
    error: text('error'),
    pass: boolean('pass'),
    kept: jsonb('kept').notNull().default([]),
    dropped: jsonb('dropped').notNull().default([]),
    durationMs: integer('duration_ms').notNull().default(0),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
  },
  (t) => ({ runCaseTrialUq: uniqueIndex('eval_run_results_run_case_trial_uq').on(t.runId, t.caseId, t.trial) }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
