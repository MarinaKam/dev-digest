# Plan — Automatic PR review (spec `server/specs/007-auto-pr-review.md`)

Branch `feat/auto-pr-review`. Server only. TDD: each task starts with a
failing test. GitHub, git and the LLM are mocks in every test
(`src/adapters/mocks.ts`); nothing touches the running app, the dev database
or a real PR.

## Phase 1 — poller (rules 1–14)

| # | Task | Files | Test first |
|---|---|---|---|
| 1 | Config: `AUTO_REVIEW_INTERVAL_MINUTES`, `AUTO_REVIEW_REPOS` → `config.autoReview = { intervalMs, repos: '*' \| string[] }` | `src/platform/config.ts` | `test/config-auto-review.test.ts`: unset → off, `0` → off, `5` → 300000, out of range → throws, repo list parsing, `*` |
| 2 | Schema: `pull_requests.auto_review_sha text` (nullable). Migration by `pnpm db:generate` — **you run it** (Do-not-touch: migrations are generated, never written) | `src/db/schema/pulls.ts`, new `src/db/migrations/0017_*.sql` | covered by task 3 |
| 3 | `PullsRepository.claimAutoReview(prId, headSha): Promise<boolean>` (conditional update, rule 2) and `listAutoReviewCandidates(workspaceId, repoId)` (open, `head_sha IS DISTINCT FROM auto_review_sha`) | `src/modules/pulls/repository.ts`, `types.ts` | `test/auto-review-claim.it.test.ts`: first claim true, second false, three concurrent claims → exactly one true, new head → true again |
| 4 | Pure helpers: `restrictDiff(diff, paths)` (rebuilds `raw` with `sliceDiff` + `parseUnifiedDiff`), `mergeAgentReviews(outcomes)` (agent-name prefix, rule 9), `autoReviewPayload(merged, diff, scope)` (calls `toReviewPayload`, forces `COMMENT`, adds the scope line, rule 10), `repoEnabled(cfg, owner, name)` | `src/modules/auto-review/helpers.ts`, `constants.ts` (`AUTO_REVIEW_MAX_PER_TICK = 5`) | `test/auto-review-helpers.test.ts` |
| 5 | Executor: `executeRuns` takes `opts.onlyFiles` (restricts the loaded diff, logs the scope) and returns each job's outcome; `ReviewService.runReviewAndWait` creates the runs like `runReview` and awaits them. `runReview` keeps its fire-and-forget behaviour | `src/modules/reviews/run-executor.ts`, `service.ts` | `test/reviews-run-and-wait.test.ts` (unit, mocks) |
| 6 | Container getters `pulls` (PullsService), `reviews` (ReviewService), `polling` (PollingService), as `repos`/`skills` already are; cross-module calls go through them (`lint:arch` forbids sibling imports) | `src/platform/container.ts` | existing suites + task 7 |
| 7 | `AutoReviewService`: `tick()` (rule 13 guard, per enabled repo: `polling.poll`, candidates, cap) and `reviewHead(workspaceId, repoId, number)` (rules 2–12) | `src/modules/auto-review/service.ts` | `test/auto-review.it.test.ts`: new PR → one posted review with inline comments; same head on next tick → nothing; new head with one changed file → only that file reviewed; force push (name diff throws) → full; empty intersection → nothing posted; already reviewed by hand → claimed, not run; no enabled agents → not claimed; all runs failed → nothing posted; 422 → second post without comments; repo not in list → nothing |
| 8 | Scheduler: start in `buildApp` when `intervalMs > 0` and `nodeEnv !== 'test'`, `unref()`, cleared in `onClose` | `src/app.ts`, `src/modules/auto-review/scheduler.ts` | `test/auto-review-scheduler.test.ts` (fake timers: overlap skipped, stop on close) |
| 9 | Docs: env table and route notes | `server/README.md`, `server/.env.example`, `server/specs/README.md`, `server/INSIGHTS.md` | — |

## Phase 2 — webhook (rules 15–20)

| # | Task | Files | Test first |
|---|---|---|---|
| 10 | `verifySignature(secret, raw, header)` (pure, `timingSafeEqual`, length check) | `src/modules/auto-review/signature.ts` | `test/webhook-signature.test.ts`: valid, wrong, missing, wrong prefix, different length, empty secret |
| 11 | `POST /webhooks/github`: scoped buffer parser, 1 MiB, 60/min, secret via `SecretsProvider`, Zod payload, `ping`/`pull_request` handling, background `reviewHead` | `src/modules/auto-review/routes.ts`, `src/modules/index.ts` | `test/webhook-github.it.test.ts`: no secret → 404; bad signature → 401 and no review; ping → 200; opened → 202 and one posted review; redelivery → no second review; `closed` → 202 accepted false; repo not enabled → accepted false; signature over re-serialised JSON (not raw bytes) is refused |
| 12 | Register the module; README webhook section (tunnel note) | `src/modules/index.ts`, `server/README.md` | — |

## Verification

In `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`, unit
`pnpm exec vitest run --exclude '**/*.it.test.ts'`, integration
`pnpm exec vitest run .it.test` (Docker, disposable Postgres per file).
`reviewer-core` is not changed. Output quoted in the report.

## Risks

- `executeRuns` is the busiest file of the server; the change is additive
  (an option and a return value) and the existing review tests guard it.
- GitHub may still refuse an inline line when the local clone's `base` is
  behind GitHub's; rule 11 covers it.
- Order of work: Phase 1 is one reviewable commit set; Phase 2 adds commits on
  the same branch. If Phase 2 does not fit, it stays as spec rules 15–20.

## Not done here

Loop cap per PR, a settings UI, storing the GitHub review id, fixer-bot
integration (spec "Out of scope").
