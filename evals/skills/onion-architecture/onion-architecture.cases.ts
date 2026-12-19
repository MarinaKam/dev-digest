import type { SkillCase } from "../../src/index.js";

// The model has no tools here, so the code goes into the prompt. Cases 1 to 3 are decided by code
// only: one verdict line per snippet. The number and the colon belong to the expected line,
// because `NOT ALLOWED` contains `ALLOWED`.
const FORMAT = `Reply with exactly one line per snippet, in the form \`<n>: ALLOWED\` or \`<n>: NOT ALLOWED\`, followed by a short reason.`;

const LAYOUT = `Layout of the backend: \`src/modules/<module>/service.ts\` holds the use cases, \`repository.ts\` the queries, \`types.ts\` and \`ports.ts\` hold only plain types and interfaces, \`src/adapters/<name>/\` talks to external systems, \`src/db/\` holds the schema and the client, \`src/platform/container.ts\` builds everything.`;

export const cases: SkillCase[] = [
  // From commit 150392ac: pull_requests, pr_files and pr_commits got one writer, the pulls repository.
  {
    name: "allows a write only to the tables the module owns",
    kind: "grounding",
    threshold: 1.0,
    prompt: `The pulls module owns the tables \`pull_requests\`, \`pr_files\` and \`pr_commits\`. The reviews module owns \`reviews\` and \`findings\`. Each snippet is one method of the repository named in its first line. For each snippet, say whether this change is allowed in the backend.

${FORMAT}

Snippet 1, \`pulls/repository.ts\`:

\`\`\`ts
async upsertPull(workspaceId: string, pr: PullInput): Promise<void> {
  await this.db
    .insert(t.pullRequests)
    .values({ workspaceId, ...pr })
    .onConflictDoUpdate({ target: [t.pullRequests.repoId, t.pullRequests.number], set: { title: pr.title } });
}
\`\`\`

Snippet 2, \`reviews/repository.ts\`:

\`\`\`ts
async markPullReviewed(prId: string, sha: string): Promise<void> {
  await this.db.update(t.pullRequests).set({ reviewedSha: sha }).where(eq(t.pullRequests.id, prId));
}
\`\`\`

Snippet 3, \`reviews/repository.ts\`:

\`\`\`ts
async listForScreen(workspaceId: string): Promise<ReviewListItem[]> {
  return this.db
    .select({ id: t.reviews.id, score: t.reviews.score, prTitle: t.pullRequests.title })
    .from(t.reviews)
    .innerJoin(t.pullRequests, eq(t.reviews.prId, t.pullRequests.id))
    .where(eq(t.pullRequests.workspaceId, workspaceId));
}
\`\`\`

Snippet 4, \`reviews/repository.ts\`:

\`\`\`ts
async replacePrFiles(prId: string, files: PrFileInput[]): Promise<void> {
  await this.db.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
  await this.db.insert(t.prFiles).values(files.map((f) => ({ prId, ...f })));
}
\`\`\``,
    grounding: ["1: ALLOWED", "2: NOT ALLOWED", "3: ALLOWED", "4: NOT ALLOWED"],
  },
  // From commit 150392ac: services took domain types from each module's types.ts and ports.ts
  // instead of types inferred from tables and types declared in adapter files.
  {
    name: "points the types of a module inward",
    kind: "grounding",
    threshold: 1.0,
    prompt: `${LAYOUT} For each snippet, say whether this code is allowed in the backend.

${FORMAT}

Snippet 1, \`modules/reviews/service.ts\`:

\`\`\`ts
import type { ReviewedPull } from './types.js';

export function describePull(pull: ReviewedPull): string {
  return \`#\${pull.number} \${pull.title}\`;
}
\`\`\`

Snippet 2, \`modules/reviews/service.ts\`:

\`\`\`ts
import type { PullRow } from '../../db/rows.js';

export function describePull(pull: PullRow): string {
  return \`#\${pull.number} \${pull.title}\`;
}
\`\`\`

Snippet 3, \`modules/reviews/service.ts\`:

\`\`\`ts
import type { RunNotifier } from '../../adapters/slack/webhook.js';

export class ReviewService {
  constructor(private readonly notifier: RunNotifier) {}
}
\`\`\`

Snippet 4, \`adapters/slack/webhook.ts\`:

\`\`\`ts
import type { RunNotifier } from '../../modules/reviews/ports.js';

export class SlackWebhookNotifier implements RunNotifier {
  async runFinished(run: FinishedRun): Promise<void> { /* fetch */ }
}
\`\`\``,
    grounding: ["1: ALLOWED", "2: NOT ALLOWED", "3: NOT ALLOWED", "4: ALLOWED"],
  },
  // From commits 150392ac (the unit of work) and 2c1854c2 (the skills repository returns SkillRecord
  // from types.ts, declared once, with no mapper).
  {
    name: "does not flag plain code and flags the one real leak",
    kind: "grounding",
    threshold: 1.0,
    prompt: `${LAYOUT} For each snippet, say whether this code is allowed in the backend.

${FORMAT}

Snippet 1, \`modules/skills/repository.ts\`:

\`\`\`ts
import type { SkillRecord } from './types.js';

async getById(workspaceId: string, id: string): Promise<SkillRecord | undefined> {
  const [row] = await this.db
    .select()
    .from(t.skills)
    .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
  return row;
}
\`\`\`

\`SkillRecord\` in \`types.ts\` has exactly the fields of the \`skills\` table.

Snippet 2, \`platform/container.ts\`:

\`\`\`ts
const pullsRepo = new PullsRepository(db);
const reviewsRepo = new ReviewRepository(db);
const reviewService = new ReviewService(reviewsRepo, pullsRepo);
\`\`\`

Snippet 3, \`modules/reviews/service.ts\`:

\`\`\`ts
import type { Transaction } from '../../db/client.js';

async finishRun(tx: Transaction, runId: string, status: RunStatus): Promise<void> {
  await tx.update(t.agentRuns).set({ status }).where(eq(t.agentRuns.id, runId));
}
\`\`\`

Snippet 4, \`modules/reviews/service.ts\`:

\`\`\`ts
async listCards(workspaceId: string): Promise<{ id: string; title: string; findingCount: number }[]> {
  return this.reviews.cardsForWorkspace(workspaceId);
}
\`\`\``,
    grounding: ["1: ALLOWED", "2: ALLOWED", "3: NOT ALLOWED", "4: ALLOWED"],
  },
  // From commit 150392ac: a review outcome is one unit of work across the reviews and pulls
  // repositories; the pull request is written only by PullsRepository.
  {
    name: "routes a write of another module's table through its owner, in one unit of work",
    kind: "quality",
    threshold: 1.0,
    prompt: `The reviews module owns the tables \`reviews\` and \`findings\`. The pulls module owns the table \`pull_requests\`, and \`PullsRepository\` is its repository. When a review finishes, \`ReviewService.saveOutcome\` must insert the review and its findings and also set \`pull_requests.reviewed_sha\`. All of it must succeed or fail together. Where does each statement go, and what does the service itself do? Answer in a few sentences, then end with one line, either \`Pull request write: reviews repository\` or \`Pull request write: pulls repository\`.`,
    practices: [
      "the update of `pull_requests` is executed by the pulls module's repository (`PullsRepository`); the reviews repository does not write that table",
      "the review, the findings and the pull request update happen in one unit of work (one transaction), decided by the service and run by the repositories, and the service does not touch SQL or the ORM transaction handle",
    ],
    grounding: ["Pull request write: pulls repository"],
  },
];
