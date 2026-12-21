import { pgTable, uuid, text, integer, timestamp, doublePrecision, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { agents } from './agents';
import { workspaces } from './core';
import { agentRuns } from './runs';

export const ciInstallations = pgTable('ci_installations', {
  id: uuid('id').primaryKey().defaultRandom(),
  agentId: uuid('agent_id')
    .notNull()
    .references(() => agents.id, { onDelete: 'cascade' }),
  repo: text('repo').notNull(),
  targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
  workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  repositoryId: text('repository_id'),
  status: text('status').notNull().default('pending'),
  workflowVersion: text('workflow_version'),
  prUrl: text('pr_url'),
  prNumber: integer('pr_number'),
  ciFailOn: text('ci_fail_on').notNull().default('critical'),
  installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('ci_installations_workspace_repository').on(table.workspaceId, table.repositoryId)]);

export const ciRuns = pgTable('ci_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
    onDelete: 'set null',
  }),
  prNumber: integer('pr_number'),
  ranAt: timestamp('ran_at', { withTimezone: true }),
  status: text('status'),
  findingsCount: integer('findings_count'),
  costUsd: doublePrecision('cost_usd'),
  githubUrl: text('github_url'),
  source: text('source'),
});


/** Provenance only: result metrics remain authoritative in agent_runs. */
export const ciRunMetadata = pgTable('ci_run_metadata', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  runId: uuid('run_id').unique().references(() => agentRuns.id, { onDelete: 'cascade' }),
  installationId: uuid('installation_id').references(() => ciInstallations.id, { onDelete: 'set null' }),
  repositoryId: text('repository_id').notNull(),
  repo: text('repo').notNull(),
  actionsRunId: text('actions_run_id').notNull(),
  attempt: integer('attempt').notNull(),
  reviewedSha: text('reviewed_sha').notNull(),
  prNumber: integer('pr_number').notNull(),
  actionsJobUrl: text('actions_job_url').notNull(),
  agentName: text('agent_name').notNull(),
  workflowVersion: text('workflow_version').notNull(),
  ciFailOn: text('ci_fail_on').notNull(),
  fingerprint: text('fingerprint').notNull(),
}, (table) => [
  uniqueIndex('ci_run_metadata_execution').on(table.workspaceId, table.repositoryId, table.actionsRunId, table.attempt),
  index('ci_run_metadata_installation_id_idx').on(table.installationId),
]);
