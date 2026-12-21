# Multi-Agent Review — Implementation Plan

## Overview
Implement selected-agent launch and durable comparisons using the existing review engine, trace drawer and L06 finding actions.
Spec: `specs/2026-12-20-multi-agent-review.md` (SPEC-2026-12-20-multi-agent-review; final by build-stage instruction).

## Execution mode
Single-agent, sequential. The build brief authorizes planning and implementation without an intermediate approval round.

## Decisions
Adopt BD-1–BD-13. Keep legacy launch unchanged; add dedicated parent launch/read endpoints. SQL stays behind ReviewRepository. Add one nullable indexed child FK. Use connected components with title-token Jaccard >= 0.5. Reuse original finding IDs and shared trace/eval components. No dependencies or live services.

## Affected modules & contracts
Reviews owns parent creation, membership reads, estimates and concurrent execution. Client owns configuration/results and PR navigation. Extend observability.ts and mirror byte-for-byte; FindingRecord/ReviewRecord attribution is unchanged for B. A merges before B.

## Architecture changes
- `server/src/modules/reviews/repository/multi-agent.repo.ts`: persistence, scoped joins and atomic parent/child creation.
- `server/src/modules/reviews/multi-agent-service.ts`: use cases and validation through the container.
- `server/src/modules/reviews/multi-agent-conflicts.ts`: pure deterministic grouping.
- `client/src/components/run-trace/**`, `components/eval-case/**`: extract existing reusable flows with their tests.
- Route-private view components use hooks; URL owns layout/filter/active run/trace.

## Phased tasks
### Phase 1 — contracts and persistence (sequential)
#### T1 — Durable membership
- Action: extend observability contracts, add nullable indexed multiRunId in runs.ts, implement scoped repository reads, grouped estimates and atomic creation; expose through repository.ts.
- Module: server/reviews and shared mirror
- Type: backend
- Skills to use: onion-architecture, drizzle-orm-patterns, zod, security
- Owned paths: `server/src/vendor/shared/contracts/observability.ts`, client mirror; `server/src/db/schema/runs.ts`; new generated migration; `server/src/modules/reviews/repository/multi-agent.repo.ts`, `repository.ts`, `types.ts`.
- Depends-on: none
- Covers: AC-5, AC-6, AC-9, AC-23, AC-24, AC-25
- Known gotchas: null cost is unknown; reviews.run_id has no FK; use workspace and PR predicates on every association read.
- Risk: high
- Acceptance: both typechecks; coordinator transaction fault/concurrent-parent/workspace/restart checks per MAR-I1.

### Phase 2 — use cases (sequential)
#### T2 — Launch, parallel settlement and grouping
- Action: implement service/routes, concurrent executor settlement, terminal failure guard, deterministic groups and honest totals.
- Module: server/reviews
- Type: backend
- Skills to use: fastify-best-practices, onion-architecture, zod, invariant-closure
- Owned paths: reviews `multi-agent-service.ts`, `multi-agent-conflicts.ts`, `routes.ts`, `run-executor.ts`, `repository/run.repo.ts`; pure helper tests under server/test.
- Depends-on: T1
- Covers: AC-4–11, AC-20–26
- Known gotchas: status commits before trace; late success is already guarded by the outcome transaction.
- Risk: high
- Acceptance: server typecheck/lint/lint:arch/unit suite; pure grouping permutations and unknown accounting; coordinator delayed-provider and late-outcome checks.

### Phase 3 — client launch and reuse (sequential)
#### T3 — Picker, hooks and shared actions
- Action: build multiAgentReview hooks and estimate helper, PR picker/latest link; extract trace and eval action components and update imports/cache invalidation.
- Module: client
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices
- Owned paths: `client/src/lib/hooks/multiAgentReview.ts`, `reviews.ts`, `trace.ts`; `client/src/lib/utils/multiAgentEstimate.ts`; PR route components; shared run-trace and eval-case components; feature messages.
- Depends-on: T2
- Covers: AC-1, AC-3–5, AC-11, AC-14, AC-17–19, AC-26
- Known gotchas: no cross-route private imports; next-intl discovers namespace files; pending launch must not retry automatically.
- Risk: medium
- Acceptance: client checks; pure estimate tests; preserve existing drawer/eval tests. UI loading/error/empty/disabled/pending/cancel states inspected statically here, coordinator verifies in isolated app.

### Phase 4 — comparison UI (sequential)
#### T4 — Configure, landing and results
- Action: implement thin pages, latest landing, configure PR/agents, columns and tabs/detail, disagreement filter, live lanes/reconnect and member-only trace URL; minimal navigation wiring.
- Module: client
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices
- Owned paths: `client/src/app/multi-agent-review/**`; feature messages; `client/src/vendor/ui/nav.ts`, app-shell navigation helpers.
- Depends-on: T3
- Covers: AC-2–4, AC-10, AC-12–26
- Known gotchas: polling must not depend on SSE; cancelled/failed/missing reviews never count as negative findings.
- Risk: medium
- Acceptance: client typecheck/lint/tests; coordinator verifies layouts, original actions, logs, retry, responsive spacing and keyboard controls.

## AC coverage
| AC | Tasks | Evidence |
|---|---|---|
| AC-1–3 | T3, T4 | Static UI path; coordinator interaction checks |
| AC-4 | T2–T4 | Pure estimate tests; scoped history query inspection |
| AC-5–9 | T1, T2 | Existing lifecycle tests; coordinator atomicity/concurrency/restart matrix |
| AC-10–16 | T2–T4 | Existing trace tests; coordinator URL/live/layout checks |
| AC-17–19 | T3, T4 | Existing action/eval tests; coordinator original-ID save/cancel |
| AC-20–22 | T2, T4 | Pure grouping boundary/permutation tests; coordinator rendered takes |
| AC-23–26 | T1–T4 | Pure null/empty metrics; coordinator scoped refusal/deletion/error checks |

## Testing strategy
Run server `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`, `pnpm exec vitest run --exclude '**/*.it.test.ts'`; client `pnpm typecheck`, `pnpm lint`, `pnpm test`. Compare changed mirrors. Generate migration once without loading an env file. No integration/e2e/Docker/live app in this stage. New tests only for pure helpers; existing tests may be updated.

## Integrity record and acceptance boundary
MAR-I1 remains the consolidated finding, owned by this executor; the spec's full mutation matrix and threat boundary apply unchanged. Trace selection -> validation -> atomic persistence -> grounded original outcomes -> membership read -> replay/poll -> both layouts -> original action/L06 save. Test attacker-controlled IDs, same-PR alternate parents, unavailable/deleted reviews and terminal-state races. Compile/unit results cannot close final-consumer acceptance. Coordinator owns isolated runtime and independent acceptance on the finished snapshot.

## Risks & mitigations
Nullable membership requires migration before use. Historical labels are live metadata. Grouping is approximate and never merges originals. Unknown cost stays unknown. No measured speedup claim.

## Out of scope
B-owned CI paths, integration/e2e execution, paid calls, browser, git writes, dependencies and environment files.

## Build-stage verification record — 2026-12-20
Base commit: `e9fe98dcee5850d3dd7af35e8ba6cb1eb302e757`; implementation is an uncommitted working-tree snapshot. One executor performed the architecture and plan-verifier passes, followed by one consolidated correction round (monetary precision, unavailable trace status, canonical UUID uniqueness and deterministic take ordering). No independent runtime acceptance is claimed.

- Server typecheck: `tsc --noEmit -p tsconfig.json`, exit 0.
- Server lint: `Checked 344 files in 64ms. No fixes applied.`; 169 warnings, 13 infos, exit 0.
- Server architecture: `no dependency violations found (253 modules, 744 dependencies cruised)`.
- Server unit suite: `Test Files 72 passed (72)`; `Tests 883 passed (883)`; 6.72s.
- Client typecheck: `tsc --noEmit`, exit 0.
- Client lint: `Checked 859 files in 84ms. No fixes applied.`; 131 warnings, 12 infos, exit 0.
- Client suite: `Test Files 140 passed (140)`; `Tests 1024 passed (1024)`; 8.92s.
- Shared observability mirror and `git diff --check`: exit 0.
- Migration generated once with dotenv directed to `/dev/null`: `0020_secret_ronan.sql`, its snapshot and journal entry. Not applied.

| Finding | General invariant | Threat boundary | Original regression | Sibling mutations | End-to-end proof | Verdict |
|---|---|---|---|---|---|---|
| MAR-I1 (executor; runtime acceptance owned by coordinator) | One atomic parent/selected roster; scoped originals and actions; terminal outcomes and unknown accounting stay authoritative | Browser IDs/URL state and asynchronous provider/network/deletion behavior; server workspace and persisted membership trusted, as defined in the spec | Pure grouping/accounting/request cases in `server/test/multi-agent-conflicts.test.ts`; existing trace suite | UUID casing, grouping permutations/bridges, missing reviews, deleted-agent identities, unknown/zero cost; added integration cases for rollback, cancellation and disjoint same-PR parents | Integration, controlled provider overlap/restart, alternate-picker and both-layout action/save/replay checks NOT RUN in this stage; independent acceptance pending | UNVERIFIED |

All four implementation tasks have source coverage. Runtime-only acceptance rows in the spec matrix remain open, including cross-workspace rejection, transaction/read-back behavior, concurrency, restart/recovery, deletion races, SSE interruption/replay, browser accessibility/layout and final L06 save/cancel. Existing unit suites and source inspection do not close those rows. The coordinator must run the added integration cases and the remaining matrix using isolated resources.

## Red-flags check
Spec is final; no requirements changed. Four ordered tasks cover all ACs. One owner per shared file. No concurrent writers. Existing shared contract edits are explicit. Runtime acceptance remains unverified until coordinator evidence exists.
