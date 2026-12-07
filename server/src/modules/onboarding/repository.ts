import { OnboardingTour } from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import { onboarding } from '../../db/schema.js';
import { eq } from 'drizzle-orm';
import type { StoredTourRow } from './types.js';

/** The only writer of the `onboarding` table: one row per repository. */
export class OnboardingRepository {
  constructor(private db: DbExecutor) {}

  /** The stored tour, or null when none is stored or its JSON no longer fits the contract. */
  async get(repoId: string): Promise<StoredTourRow | null> {
    const [row] = await this.db.select().from(onboarding).where(eq(onboarding.repoId, repoId));
    if (!row) return null;
    const parsed = OnboardingTour.safeParse(row.json);
    if (!parsed.success) return null;
    return { repoId: row.repoId, tour: parsed.data, generatedAt: row.generatedAt };
  }

  /** Insert the tour, or replace the repository's row (one row per repository, AC-28). */
  async upsert(repoId: string, tour: OnboardingTour): Promise<void> {
    const generatedAt = new Date(tour.generated_at);
    await this.db
      .insert(onboarding)
      .values({ repoId, json: tour, generatedAt })
      .onConflictDoUpdate({ target: onboarding.repoId, set: { json: tour, generatedAt } });
  }
}
