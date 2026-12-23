# Agent Performance — Implementation Plan

## Overview
Implement the workspace dashboard and missing minimal agent Stats using one read-only aggregation service, with explicit period, sample, cost and missing-data semantics.
Spec: [SPEC-2026-12-22-agent-performance](../../specs/2026-12-22-agent-performance.md), approved for implementation by the build brief.
Grounding: clean `feat/agent-performance` at `724a6c0f08fc18fc95b9db57b21179ec853f5607`; refresh only changed evidence before execution.

## Execution mode
Single-agent — set by the user; one executor follows T1→T2→T3→T4→T5→T6, with one independent acceptance review at the finished boundary. No parallel implementation agents.

## Decisions / readiness
Ready to plan under the brief's no-question/default instruction: 12 checkable ACs, no unresolved clarification; the normal readiness pause is explicitly waived for these two documents.
- REC1 adopted: new `agent-performance` read-model module owns both aggregate endpoints and history; avoids duplicating rules inside agents/reviews. Medium effort, no writes to their tables.
- REC2 adopted: reuse existing contracts with explicit extensions, the shared trace drawer and existing cost formatter; no dependency or schema change. Low effort.
- REC3 adopted: UTC calendar periods and URL-resolved bounds, pooled acceptance, small-sample threshold 20, all-status run counts, completed-only cost/duration; these are spec defaults, not existing Stats behavior.
- REC4 adopted: recorded/unreconciled cost label and unknown-model bucket; CI summary rows included once, CI detail unavailable. No historical attribution invented.
- REC5 adopted: aggregated SQL plus a consistent read snapshot; no fetching every run/finding into application memory, no query per agent. New indexes only after measured need and separate approval, not in this plan.

## AC coverage
Test aliases below are exact paths owned by the tasks; each test case name starts with its AC-ID.
| AC | Tasks | Test that proves it |
|---|---|---|
| AC-1 | T4 | `AgentPerformanceView.test.tsx`: Global navigation, table, KPI/breakdown labels, keyboard/text alternatives |
| AC-2 | T1–T5 | `agent-performance.test.ts`: period validation; `agent-performance.it.test.ts`: boundaries; `PerformancePeriod.test.tsx`: apply/cancel/reload/back/UTC |
| AC-3 | T2,T4 | `agent-performance.it.test.ts`: population/ties/orphans; `AgentPerformanceView.test.tsx`: zero-run row and most active |
| AC-4 | T1,T2,T4,T5 | `agent-performance.test.ts`: null/zero/precision; `.it.test.ts`: cost conservation; both view tests: coverage and cost label |
| AC-5 | T1,T2,T4,T5 | `.it.test.ts`: weighted decisions, invalid/current states; both view tests: 0/1/19/20 samples |
| AC-6 | T3,T4 | `AgentPerformanceView.test.tsx`: sorting/nulls/ties/expand/View/orphan; hook test: only GET |
| AC-7 | T2,T5 | `.it.test.ts`: exact shared-field parity; `AgentStatsTab.test.tsx`: matching values, categories/severity and switching agent |
| AC-8 | T2,T5 | `.it.test.ts`: history pagination/scoped availability; `AgentStatsTab.test.tsx`: drawer open/close/missing CI/trace/history failure |
| AC-9 | T3–T5 | both view tests: loading/error/stale/empty/zero-run/no-cost/no-decisions; hook test: refetch failure |
| AC-10 | T2–T5 | `.it.test.ts`: no adapter calls/writes; hook and both view tests: reload/retry/sort/expand/range/trace issue GET only |
| AC-11 | T1,T2 | `.it.test.ts`: foreign/malformed IDs, workspace-scoped joined metadata and trace access |
| AC-12 | T2–T5 | `.it.test.ts`: concurrent update snapshot; hook and both view tests: out-of-order responses and agent/range changes |

## Affected modules & contracts
Server: new read-model module; module registry and container wiring; GET routes in server README. Client: global route, Stats tab, shared period control, domain hooks, Global nav and translations.
Contract edits are intentional: `productionize.ts` (`AgentPerf`, `AgentPerfRow`, `PerfCostSegment`) and `observability.ts` (`AgentStats`); nullable orphan identity, summary decision/identity counts, period/coverage/cost basis/category counts and stable segment keys. Existing trend shapes stay intact.
Add `contracts/agent-performance.ts` for common period/query/coverage/category schemas and history DTO; export from `index.ts`. It must not import either consuming contract (no cycle). Mirror every shared change server→client.

## Architecture changes
`server/src/modules/agent-performance/{types,helpers,constants}.ts` are pure domain data/rules; `repository.ts` owns scoped grouped SQL and snapshot transactions; `service.ts` orchestrates and maps API DTOs; `routes.ts` validates and delegates. Container creates the repository; services take Container per project convention.
Thin `client/src/app/agent-performance/page.tsx` renders a Client Component view. Hooks own API calls/cache keys; URL state uses `useQueryParams`. Stats is route-private; period controls shared across the two real consumers live under `components/agent-performance/`.
Reuse `components/run-trace/RunTraceDrawer`; show unavailable on CI or absent trace rather than adding an alternate reader or mutator. Reuse `formatMultiAgentCost` from `lib/utils/multiAgentEstimate.ts` (already exported as formatCost by the trace helper); no route-private cross-imports.

## Phased tasks
### Phase 1 — Contracts and read model (sequential)
#### T1 — Define shared requests, metrics and history
- Action: extend the named schemas per spec; share period/coverage fields, document every denominator and null case, validate real RFC3339 dates and bounds; add strict fixture factories and mirror tests.
- Module: shared contracts. Type: backend. Skills to use: typescript-expert, zod, unit-testing.
- Owned paths: `server/src/vendor/shared/contracts/{agent-performance,productionize,observability}.ts`, `server/src/vendor/shared/index.ts`, exact mirrors under `client/src/vendor/shared/`; `server/test/agent-performance-contracts.test.ts`; `client/src/test/fixtures/agent-performance.ts`.
- Depends-on: none. Covers: AC-2, AC-4, AC-5, AC-7, AC-8, AC-11.
- Known gotchas: client production code imports shared types only; values are allowed in test fixture factories. Existing contracts have no consumer implementing Stats.
- Risk: medium (explicit contract extension). Acceptance: server `pnpm exec vitest run test/agent-performance-contracts.test.ts`; both packages `pnpm typecheck`; all pass, mirror equality asserted.
#### T2 — Implement one aggregation service and three GET routes
- Action: build scoped run population, independently preaggregate findings before joining costs, share aggregation for global/detail, and page history separately. Return all current agents plus orphan bucket; resolve history metadata/trace availability by scoped joins. Use one read-only repeatable-read snapshot per response (including agent-existence check); no table writes or adapters.
- Module: server/agent-performance. Type: backend. Skills to use: onion-architecture, drizzle-orm-patterns, fastify-best-practices, security, unit-testing.
- Owned paths: `server/src/modules/agent-performance/{types,helpers,constants,repository,service,routes}.ts`; `server/src/platform/container.ts`; `server/src/modules/index.ts`; `server/test/agent-performance.test.ts`; `server/test/agent-performance.it.test.ts`; `server/README.md`.
- Depends-on: T1. Covers: AC-2, AC-3, AC-4, AC-5, AC-7, AC-8, AC-10, AC-11, AC-12.
- Known gotchas: grouped read models may join other tables but never write them; services cannot import ORM or sibling modules. Cost null≠zero, non-done residue must be explicitly excluded. CI canonical metrics are agent_runs, not ci_runs; trace can lag completion.
- Risk: high (aggregation correctness). Acceptance: server `pnpm exec vitest run test/agent-performance.test.ts test/agent-performance.it.test.ts`; `pnpm lint:arch`; pass with DB tests actually executed, not skipped. Bound statement count independent of population; compare global/detail against hand-calculated fixture values.

### Phase 2 — Shared client data and dashboard (sequential)
#### T3 — Period controls and query hooks
- Action: add key factories including agent, from/to and history page; use api.get, no placeholder result from another period and no autonomous polling. Build shared preset/custom control with Apply/Cancel, UTC labels, URL persistence and validation (custom end today clamps to captured now). Preset reselection refreshes bounds; ordinary reload retains them.
- Module: client/lib + shared control. Type: ui. Skills to use: frontend-architecture, react-best-practices, react-testing-library.
- Owned paths: `client/src/lib/hooks/agent-performance.ts`, `client/src/lib/hooks/agent-performance.test.tsx`, `client/src/lib/agent-performance-period.ts`, `client/src/lib/agent-performance-period.test.ts`; `client/src/components/agent-performance/PerformancePeriod/{PerformancePeriod.tsx,PerformancePeriod.test.tsx,index.ts,styles.ts}`; `client/messages/en/agentPerformance.json`, `client/messages/en/agents.json`, `client/messages/en/shell.json` (sole i18n owner for all feature copy).
- Depends-on: T2. Covers: AC-2, AC-6, AC-9, AC-10, AC-12.
- Known gotchas: query keys live with hooks; schema values must not enter the Next bundle; use fireEvent (user-event is not installed).
- Risk: medium. Acceptance: client `pnpm exec vitest run src/lib/hooks/agent-performance.test.tsx src/lib/agent-performance-period.test.ts src/components/agent-performance/PerformancePeriod/PerformancePeriod.test.tsx`; prove valid/invalid/cancel/disabled states, key separation and late-response handling, with zero mutations.
#### T4 — Global dashboard and navigation
- Action: build four KPIs, sortable table, bounded trend expansion and textual/SVG cost breakdowns with existing UI primitives; add only Agent Performance to a new Global group, leaving other nav entries in place. Use translation keys for new labels. Preserve resolved bounds in View/back links.
- Module: client global route. Type: ui. Skills to use: frontend-architecture, react-best-practices, react-testing-library.
- Owned paths: `client/src/app/agent-performance/page.tsx`; `client/src/app/agent-performance/_components/AgentPerformanceView/{AgentPerformanceView.tsx,AgentPerformanceView.test.tsx,index.ts,helpers.ts,styles.ts}`; its `_components/{PerformanceSummary,PerformanceTable,CostBreakdown}/` component/index/styles files; `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/shell/Sidebar.tsx`; `client/README.md`.
- Depends-on: T3. Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-9, AC-10, AC-12.
- Known gotchas: AppShell active-key mapping already exists; nav registry currently has no Global group. Wire translated new group/item labels in Sidebar using existing shell messages; don't refactor unrelated labels. Pure sort logic belongs beside its consumer; no component recalculates server aggregates.
- Risk: medium. Acceptance: client `pnpm exec vitest run src/app/agent-performance`; cover populated/loading/error/retry/stale/no-agents/no-runs/zero-run-row states, missing-cost/decisions, sorting/expansion and View; keyboard/screen-reader attributes and GET-only request assertions.

### Phase 3 — Agent drill-down and acceptance (sequential)
#### T5 — Minimal Stats and stored history
- Action: add Stats to tabs and SIDE_TABS; render shared period control plus four metrics, severity/category totals and paged run history. Open existing drawer only for available traces, preserving period on close/back and agent-sidebar switches; distinguish history error from metrics error. Do not add CI sync or run buttons.
- Module: client agent detail. Type: ui. Skills to use: frontend-architecture, react-best-practices, react-testing-library.
- Owned paths: `client/src/app/agents/[id]/_components/constants.ts`; `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`; `client/src/app/agents/[id]/_components/AgentEditor/_components/AgentStatsTab/{AgentStatsTab.tsx,AgentStatsTab.test.tsx,index.ts,styles.ts}` and its `_components/{FindingsBreakdown,PerformanceRunHistory}/` component/index/styles files; `client/src/app/agents/[id]/_components/AgentEditorView/_components/AgentSidebar/AgentSidebar.tsx`.
- Depends-on: T4. Covers: AC-2, AC-4, AC-5, AC-7, AC-8, AC-9, AC-10, AC-12.
- Known gotchas: SIDE_TABS must include stats or Config renders underneath. Sidebar links currently carry tab only; preserve bounds explicitly. Shared drawer supports optional PR, but CI has no persisted trace; don't invent one or infer availability from status alone.
- Risk: medium. Acceptance: client `pnpm exec vitest run src/app/agents`; new Stats tests assert parity, no stale agent values, all loading/error/empty/partial states, 51+ run pagination, trace open/close/unavailable, and no mutations. Existing editor tests remain green.
#### T6 — Final verification, independent acceptance and handoff
- Action: execute package checks once on final code, run pr-self-review and one independent AC acceptance pass on the fixed commit/uncommitted fingerprint; consolidate failures by invariant. Record learned non-obvious insights only if any. Maintain AC→task→test→commit evidence; don't call skipped tests passed.
- Module: server/client and delivery docs. Type: ui. Skills to use: pr-self-review, engineering-insights, demo-video (later main-session gate), invariant-closure if a serious finding arises.
- Owned paths: `server/INSIGHTS.md`, `client/INSIGHTS.md`, `specs/README.md`; later `docs/demos/feat-agent-performance.md` (gate branch slug), no product-code ownership. Any failure returns to its original task and reruns only affected checks plus required final gates.
- Depends-on: T5. Covers: AC-1–AC-12.
- Known gotchas: this worktree cannot use the user's :3000/:3001 or development DB. One executor; independent review runs sequentially, never alongside changing files. No cost/model eval is needed because no prompt/skill/agent definition changes.
- Risk: medium (environment-dependent UI evidence). Acceptance: commands below pass with output quoted; review records exact content and every AC. UI/video remain explicitly pending if no authorized isolated app exists; no push while demo gate is unmet.

## Testing strategy
Before execution, record fresh baseline using `/run-plan`; preserve evidence for unchanged code. No checks or app access are performed while authoring these two Markdown files.
Final server checks, in `server/`: `pnpm typecheck`; `pnpm lint`; `pnpm lint:arch`; `pnpm exec vitest run --exclude '**/*.it.test.ts'`; `pnpm exec vitest run .it.test`. Final client checks, in `client/`: `pnpm typecheck`; `pnpm lint`; `pnpm test`. Quote command outcomes; no broad reruns without changed code or unresolved failures.
DB tests use a fresh Testcontainers Postgres via `test/helpers/pg.ts`, not Compose/dev DB: inspect container names/mounts/endpoints first, record the exact created container, and clean up only that fixture. No existing env reads/edits, reuse of working verify directories, or shared service teardown. If isolation cannot be established, stop that check and report why.
Fixture matrix: two workspaces; enabled/disabled/orphan/duplicate-name agents; every status/source; boundary/out-of-range timestamps; 0/null/tiny costs plus non-done cost residue; missing duration/model; multiple findings per run and unlinked/foreign reviews; current decisions including pending/both flags and 0/1/19/20 denominators; 51+ history rows; missing trace/PR; concurrent updates. Hand-compute pooled ratio and both cost partitions, don't merely compare two endpoints sharing the same bug.
Read-only proof: after app boot, snapshot relevant stored rows; exercise all three endpoints repeatedly plus trace, with provider/review/CI adapter spies that fail if invoked; assert unchanged records and zero calls. Query logs/counts must not expose secrets. In client tests intercept requests across the complete interaction sequence, permitting only expected GETs.

## Risks & mitigations / delivery
- Historical provenance and CI detail are absent; preserve unknowns/disclaimer rather than expanding ingestion/schema scope. Concurrent requests may legitimately see different stored snapshots; compare against frozen fixtures and identical bounds.
- No historical snapshot is retained after deletion/reversal of findings; this is current stored state for period-selected runs. Orphan identity cannot be reconstructed or ranked as one agent.
- Demo scenario (later, after checks → pr-self-review → authorized UI check → user diff review): populated dashboard, 1-day/30-day/custom ranges, same-agent Stats comparison, cost/sample disclosures, expansion, trace open/close and empty period (or controlled error). Record as `docs/demos/feat-agent-performance.md` using demo-video; use existing stored data, never start reviews to populate it. Report console/failed requests and each checked/unchecked state.
- In an approved sibling `/run-plan`, stop after review committed/not pushed if isolated UI/video is unavailable; main session completes gates. This authoring session performs no git writes. Later submit separate homework PR using the project template/course checklist and demo links; keep all known limits explicit.

## Out of scope
Everything excluded by the spec: skill Stats/memory/skill usage, CI sync, billing reconciliation, migration/dependency changes, model calls, new trends, unrelated cleanup. Runtime agents and prompts remain unchanged.

## Red-flags check
- [x] Spec has stable ACs and no open clarification; implementation is explicitly approved by the build brief.
- [x] Single executor and sequential DAG; each hotspot (shared/mirror, container/registry, i18n) has one owner; every task has AC coverage and runnable acceptance.
- [x] UI ACs include client tests; DB queries have integration tests; contract widening is explicit; unknown billing/data is not fabricated.
- [x] No migration/dependency or live-environment changes planned; UI/video limitations and later delivery gates are explicit.
