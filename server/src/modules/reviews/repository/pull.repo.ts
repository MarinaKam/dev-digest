import { and, eq } from 'drizzle-orm';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { Intent, IntentContext } from '@devdigest/shared';
import type { PrFilePatch, ReviewedPull, ReviewedRepo } from '../types.js';

// ---- PR lookup (workspace-scoped) -----------------------------------------

export async function getPull(
  db: DbExecutor,
  workspaceId: string,
  prId: string,
): Promise<ReviewedPull | undefined> {
  const [row] = await db
    .select()
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
  return row;
}

export async function getRepo(
  db: DbExecutor,
  repoId: string,
): Promise<ReviewedRepo | undefined> {
  const [row] = await db.select().from(t.repos).where(eq(t.repos.id, repoId));
  return row;
}

export async function getPrFiles(
  db: DbExecutor,
  prId: string,
): Promise<PrFilePatch[]> {
  return db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
}

// ---- intent ---------------------------------------------------------------

export async function upsertIntent(
  db: DbExecutor,
  prId: string,
  intent: Intent,
  context: IntentContext,
): Promise<void> {
  await db
    .insert(t.prIntent)
    .values({
      prId,
      intent: intent.intent,
      inScope: intent.in_scope,
      outOfScope: intent.out_of_scope,
      context,
    })
    .onConflictDoUpdate({
      target: t.prIntent.prId,
      set: {
        intent: intent.intent,
        inScope: intent.in_scope,
        outOfScope: intent.out_of_scope,
        context,
      },
    });
}

export async function getIntent(
  db: DbExecutor,
  prId: string,
): Promise<{ intent: Intent; context: IntentContext } | undefined> {
  const [row] = await db.select().from(t.prIntent).where(eq(t.prIntent.prId, prId));
  if (!row) return undefined;
  return {
    intent: { intent: row.intent, in_scope: row.inScope, out_of_scope: row.outOfScope },
    context: row.context ?? { confidence: 'low', sources: [] },
  };
}
