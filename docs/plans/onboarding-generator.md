# Onboarding Generator — Implementation Plan

## Overview
For an indexed repository the user opens Onboarding Tour in the sidebar
(`/repos/:repoId/onboarding`), clicks "Generate onboarding tour" and, after a
"Generating…" state, reads a five-section tour: Architecture overview, Critical
paths, How to run locally, Guided reading path, First tasks. Every fact (stack,
folders, routes, run commands, ranked files, dependency chains) comes from the
repo-intel index and a few root manifests by deterministic code; exactly one
structured model call writes the narrative over those facts, and the answer is
grounded so no invented path, folder or command survives. When the index is
degraded, has no rank, or the call fails, the page shows the deterministic
skeleton with an honest status. One log line per generation carries the call
count, tokens and cost; the page shows the model and cost.

Spec: `specs/2026-12-06-onboarding-generator.md`
(SPEC-2026-12-06-onboarding-generator, Status: approved, approved by the user).

## Execution mode
multi-agent — chosen by the planner (not a close call, so not put to the user) — a read-only
preflight (T0) and 9 implementation tasks (T1–T9) over
three packages (`server/`, `reviewer-core/`, `client/`); after the contract
task, four tasks run at once (Phase 2), two in Phase 3. Single-agent stays
possible: run the tasks in ID order.

### Rules every implementer brief repeats
- No live app: never open `localhost:3000` / `localhost:3001`, never run SQL,
  seeds or migrations against the development database, never click Remove,
  Delete, Save, Run or Generate in the running app. Verification is the package
  checks and the test suites below. A UI check in the running app happens
  later, only through the `demo-video` skill, with every data-changing step
  approved by the user first.
- No `isolation: "worktree"`, no remote isolation, no `.claude/worktrees/`:
  every implementer works on `feat/l05-lab` in the project root; Owned paths
  keep them apart. No git writes by implementers.
- Installs, `pnpm db:generate`, `pnpm db:migrate` and deleting tracked files
  are the user's: report them under "Commands for the user". This plan needs
  none of them (no new dependency, no schema change).
- Never edit lock files, existing files in `server/src/db/migrations/`, any
  `.env` file, or the spec.
- Lint is Biome: fix touched lines by hand; never `biome lint --write`; never
  add a file to `biome.json` `overrides`.

## Decisions
- Q1: Approve the spec as written? → approved by the user (Status set to
  `approved` by the orchestrating session; the spec is not edited here).
- Q2: Branch and ordering → `feat/l05-lab`, after the Project Context work is
  committed on it. T0 checks that before any code task starts (lab work shares
  one branch).
- Q3: How is "exactly one call, no retry" enforced? → strict:
  `maxRetries: 0` (no reprompt) plus a new optional
  `transportRetries?: number` on `StructuredRequest`
  (`server/src/vendor/shared/adapters.ts:55`), honoured by
  `OpenAIProvider`, `AnthropicProvider` (`server/src/adapters/llm/`) and
  `OpenRouterProvider` (`reviewer-core/src/llm/openrouter.ts`); `0` means one
  transport attempt. Unset keeps today's behaviour for every other caller.
  (T1 contract, T3 adapters.)
- Q4: Background job → in-memory fire-and-forget with a static `running` map
  per repo and the last server error per repo kept in memory, as
  `server/src/modules/conventions/service.ts:59`, `:79-92` keeps its run
  (EC-8). Not `container.jobs`: its per-job timeout is 120 s
  (`server/src/platform/jobs.ts:72`), equal to the model timeout, and it
  retries a failed handler (`jobs.ts:90-99`). Unlike conventions, POST returns
  202 at once and does not await the run. (T5.)
- REC1: facade read `getRankedFiles(repoId, n)` returning
  `{path, pagerank, hotness, rank, percentile}` ordered by `rank` DESC, `path`
  ASC, junk paths excluded; `pipeline/rank.ts:51` writes
  `rank = pagerank * (1 + hotness)` explicitly. No `INDEXER_VERSION` bump: the
  stored values are identical while hotness is 0. → adopted (T2).
- REC2: `IndexState` gains optional `hasState`, `filesBounded` and
  `partialReason`; the incremental pass carries `stats.bounded` forward
  (today `pipeline/incremental.ts:275-285` drops it, so AC-8 would lose "of Y"
  after any resync). → adopted (T2).
- REC3: facade read `getRepoFacts(repoId)` for stack, structure, run commands
  and routes; reads only a fixed list of root manifests, at most 8 existing
  files, at most 64 KB each, through the clone-path guard. → adopted (T2).
- REC4: the new shared enum is `RepoIndexStatus` (values `full`, `partial`,
  `degraded`, `failed`); `IndexStatus` already names another object in
  `contracts/platform.ts:298`. → adopted (T1).
- REC5: the onboarding service enforces the 120 s limit itself
  (`AbortSignal.timeout(120_000)` as `signal`, plus `timeoutMs: 120_000`),
  because `OpenRouterProvider` ignores `timeoutMs` and uses its own 180 s
  attempt timer; errors map to reasons by one pure function
  (`ConfigError` / no key → `llm_unavailable`; `TimeoutError`, `AbortError`,
  abort of the signal → `llm_timeout`; schema failure after the single attempt
  → `llm_invalid_output`; anything else → `llm_failed`). → adopted (T4, T5).
- D-plan-1 (technical, needed by AC-19a): `OnboardingTour` gains
  `index_partial_reason: "soft_budget" | "graph_failed" | "parse_errors" |
  "no_files" | null`. The spec's contract table has no field for the
  partial-index reason the page must show; this is an additive field, not a
  requirement change. The client words each code.
- D-plan-2 (technical): `facts[].label` in the Architecture section holds a
  stable key (`languages`, `manifests`, `dependencies`, `folders`), and the
  missing-facts texts of AC-22 are rendered by the client from empty lists,
  so every user-facing string stays in `next-intl` messages.
- D-plan-3 (spec note, not a requirement change): a `full` index with no
  `file_rank` rows (only possible with `REPO_INTEL_ENABLED` off, because the
  facade then reads empty) is a skeleton with reason `no_rank`, as the spec's
  Configuration section states. AC-14's one call applies whenever rank rows
  exist and the status is `full` or `partial`.
- D-plan-4: manifests are read only at the repository root, in this fixed
  order, stopping after 8 files that exist: `package.json`, `pyproject.toml`,
  `requirements.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `Dockerfile`,
  `docker-compose.yml`, `compose.yaml`, `Makefile` (NFR-3, Inputs table).
- D-plan-5: the model-output schema has no length or count limits (strict
  JSON-schema mode of the providers handles them poorly); text caps (body
  4,000, reason/note 300, task title 200) and "first 3 valid tasks" are applied
  by the grounding helper, so an over-long answer is trimmed, not rejected.

## AC coverage
| AC | Tasks | Test that proves it |
|---|---|---|
| AC-1 | T6, T8 | `client/src/components/app-shell/AppShell/helpers.test.ts` "WORKSPACE order: Pull Requests, Onboarding Tour, Project Context"; `client/src/app/repos/[repoId]/onboarding/_components/OnboardingView/OnboardingView.test.tsx` "breadcrumb owner/repo › Onboarding Tour" |
| AC-2 | T6 | `AppShell/helpers.test.ts` "`/repos/r1/onboarding` → onboarding-tour; `/onboarding` → not onboarding-tour" |
| AC-3 | T2, T5, T8 | `server/test/onboarding.it.test.ts` "no clone / no index state → state unavailable; POST 409 onboarding_unavailable"; `OnboardingView.test.tsx` "unavailable: empty text, no Generate button" |
| AC-4 | T8 | `OnboardingView.test.tsx` "none: Generate onboarding tour + one-call ~5,000 tokens line; text has no 'indexes'" |
| AC-5 | T5, T6, T8 | `onboarding.it.test.ts` "POST → 202 {state: generating}; GET generating until done"; `client/src/lib/hooks/onboarding.test.ts` "polls while generating, stops after"; `OnboardingView.test.tsx` "Generating… shown" |
| AC-6 | T5, T8 | `onboarding.it.test.ts` "second POST while running → 409 onboarding_running"; `OnboardingView.test.tsx` "Generate/Regenerate disabled while generating" |
| AC-7 | T7, T8 | `OnboardingView.test.tsx` "ready: header, subline, Regenerate, Share link, On this page with 5 items, 5 open cards in order" |
| AC-8 | T2, T6, T8 | `server/test/repo-intel-onboarding-reads.test.ts` "filesBounded from stats, kept by incremental"; `client/src/lib/onboarding.test.ts` "X of Y when total > indexed"; `TourHeader.test.tsx` |
| AC-9 | T5, T8 | `onboarding.it.test.ts` "stale true when index sha moved"; `TourBanners.test.tsx` "Index changed since this tour — Regenerate" |
| AC-10 | T7, T8 | `TourSectionCard.test.tsx` "Enter/Space/click toggle, aria-expanded"; `TourToc.test.tsx` "click scrolls to section id" |
| AC-11 | T2, T4 | `server/test/repo-intel-rank-map.test.ts` "rank = pagerank × (1 + hotness)"; `repo-intel-onboarding-reads.test.ts` "getRankedFiles rank DESC, path ASC, junk excluded"; `server/test/onboarding-helpers.test.ts` "reading path equals top ranked files" |
| AC-12 | T6, T7 | `client/src/lib/onboarding.test.ts` "allHotnessZero"; `FileListSection.test.tsx` "import-graph-only note when every hotness is 0" |
| AC-13 | T2, T5 | `repo-intel-onboarding-reads.test.ts` "getRepoFacts reads only manifest paths (spy on clone reader), ≤ 8 files, ≤ 64 KB"; `server/test/onboarding-service.test.ts` "no index job enqueued" |
| AC-14 | T1, T3, T4, T5 | `onboarding-service.test.ts` "full index → MockLLM records 1 call with the Onboarding Tour model, maxRetries 0, transportRetries 0; tour outcome narrative, llm_calls 1" |
| AC-15 | T4 | `onboarding-helpers.test.ts` "invented path, folder and command dropped; dropped count" ; `onboarding-service.test.ts` "items_dropped logged" |
| AC-16 | T4 | `onboarding-helpers.test.ts` "reversed answer order leaves skeleton order" |
| AC-17 | T7 | `ArchitectureSection.test.tsx` "invalid diagram → no diagram, text kept" |
| AC-18 | T4, T5 | `onboarding-helpers.test.ts` "500 routes → under 5,000 tokens; trim order routes, deps, folders, commands; reading path and chains ≥ 5"; `onboarding-service.test.ts` "log has tokens estimate" |
| AC-19 | T4, T5 | `onboarding-service.test.ts` "degraded / failed → 0 calls, skeleton index_not_full; partial without rank → no_rank" |
| AC-19a | T2, T4, T5, T8 | `onboarding-service.test.ts` "partial with rank → 1 call, index_status partial, index_partial_reason set"; `TourBanners.test.tsx` "Built from a partial index: <reason>" |
| AC-20 | T3, T4, T5 | `onboarding-service.test.ts` one case per reason (`llm_failed`, `llm_timeout`, `llm_invalid_output` → llm_calls 1; `llm_unavailable` → 0); `server/test/llm-transport-retries.test.ts`; `reviewer-core/test/openrouter-transport.test.ts` "transportRetries 0 → one attempt" |
| AC-21 | T4, T7, T8 | `TourBanners.test.tsx` "banner text per reason + Regenerate"; section tests "skeleton content, First tasks 'Not available without the model'" |
| AC-22 | T4, T7 | `FileListSection.test.tsx`, `RunStepsSection.test.tsx`, `ArchitectureSection.test.tsx`, `FirstTasksSection.test.tsx` "missing-facts text when list empty" |
| AC-23 | T5 | `onboarding.it.test.ts` "narrative stored, failing regeneration → row outcome skeleton" |
| AC-24 | T6, T7 | `client/src/lib/onboarding.test.ts` "githubBlobUrl encodes each segment"; `FileListSection.test.tsx` "href, target _blank, rel noopener noreferrer" |
| AC-25 | T6, T7 | `client/src/lib/hooks/useCopyFeedback.test.ts`; `RunStepsSection.test.tsx` "copy writes command without note; Copied for ~2 s (fake timers); Copy failed when clipboard rejects" |
| AC-26 | T6, T8 | `TourHeader.test.tsx` "Share link copies location.href; Copied" |
| AC-27 | T4, T5 | `onboarding-service.test.ts` "logger fake receives exactly one record with repo, model, llm_calls, tokens_in, tokens_out, cost_usd, duration_ms, items_dropped, outcome; no prompt text" |
| AC-28 | T5 | `onboarding.it.test.ts` "two generations → one onboarding row with the second values" |
| AC-29 | T6, T8 | `TourHeader.test.tsx` "model · $cost; 'no model call' for a 0-call skeleton" |
| AC-30 | all | manual Verification scenario of the spec (page + log line); not automatable here — see Testing strategy |

## Affected modules & contracts
- `server/src/vendor/shared` (+ mirror `client/src/vendor/shared`) — replace the
  unused `Onboarding*` shapes; add `transportRetries` to `StructuredRequest`.
- `server/src/modules/repo-intel` — new facade reads, `IndexState` fields,
  explicit rank formula, `bounded` carried by the incremental pass.
- `server/src/platform/clone-files.ts` — a bounded head read for manifests.
- `server/src/adapters/llm/{openai,anthropic}.ts`,
  `reviewer-core/src/llm/openrouter.ts` — honour `transportRetries`.
- `server/src/modules/onboarding/` (new) — owns the `onboarding` table.
- `server/src/prompts/onboarding.system.md` — rewritten for the five kinds.
- `client/` — nav item, `activeKeyFor`, hooks, i18n namespace, page.
- Contracts, explicit callout:
  - **Replaced** (existing, unused outside `server/test/contracts.test.ts`):
    `Onboarding`, `OnboardingSection`, `OnboardingLink` in
    `contracts/knowledge.ts:28-47`. Grep found no other consumer in `server/`,
    `client/`, `mcp-server/` or `e2e/`.
  - **Added**: `RepoIndexStatus`, `OnboardingSectionKind`,
    `OnboardingDegradedReason`, `OnboardingPartialReason`, `OnboardingTourFile`,
    `OnboardingRunStep`, `OnboardingFirstTask`, `OnboardingFact`,
    `OnboardingTourSection`, `OnboardingTour`, `OnboardingViewState`,
    `OnboardingView`, `OnboardingGenerateAccepted`, `OnboardingNarrative`
    (model output), constants `ONBOARDING_*`.
  - **Changed port (additive, optional)**: `StructuredRequest.transportRetries`.
  - No DB schema change: the existing `onboarding` table
    (`server/src/db/schema/context.ts:120-126`) stores the tour JSON.

## Architecture changes
- `server/src/vendor/shared/contracts/knowledge.ts` — Domain (shared contract) — tour, view and model-output schemas.
- `server/src/vendor/shared/adapters.ts` — Domain (port) — `transportRetries`.
- `server/src/modules/repo-intel/types.ts` — Domain — `RankedFileRow`, `RepoFacts`, `IndexState` fields, two facade methods.
- `server/src/modules/repo-intel/helpers.ts` (new) — Domain, pure — manifest parsers, folder/language counts, `partialReasonFromStats`.
- `server/src/modules/repo-intel/service.ts` / `repository.ts` — Application / Infrastructure — the reads.
- `server/src/modules/onboarding/{constants,types,helpers}.ts` — Domain, pure — skeleton, call decision, budget trim, grounding, error→reason, DTO and log mapping.
- `server/src/modules/onboarding/prompt.ts` — Domain (pure message builder over `loadPrompt` + `wrapUntrusted`).
- `server/src/modules/onboarding/service.ts` — Application — run, model call, store, log.
- `server/src/modules/onboarding/repository.ts` — Infrastructure — the only writer of `onboarding`.
- `server/src/modules/onboarding/routes.ts` + `server/src/modules/index.ts` — Edge.
- `client/src/app/repos/[repoId]/onboarding/` — Client Components route (the app is client-rendered; `page.tsx` is a thin entry).

```mermaid
flowchart LR
  R[routes.ts] --> S[OnboardingService]
  S -->|getIndexState, getRankedFiles, getCriticalPaths, getRepoFacts| RI[container.repoIntel]
  S --> H[helpers.ts: skeleton, budget, grounding]
  S --> P[prompt.ts + onboarding.system.md]
  S -->|one completeStructured, maxRetries 0, transportRetries 0| L[container.llm]
  S --> REPO[OnboardingRepository: onboarding table]
  S --> LOG[app.log: one line]
```
The service is the only place with I/O; everything it decides (call or not,
what to send, what to keep) is a pure helper tested on its own.

## Phased tasks

### Phase 0 — Preflight (sequential, run by `/run-plan` before any implementer)
#### T0 — Check that Project Context has landed
- Action: confirm the Project Context work is committed on `feat/l05-lab` and
  the shared paths are clean. Run
  `git status --short -- client/src/vendor/ui/nav.ts server/src/modules/index.ts server/test/contracts.test.ts server/INSIGHTS.md server/README.md client/README.md client/src/components/markdown-body server/src/vendor/shared client/src/vendor/shared server/src/platform/clone-files.ts server/src/modules/repo-intel`
  and `git ls-files client/src/components/markdown-body/MarkdownBody/MarkdownBody.tsx server/src/modules/project-context/routes.ts`.
  If any path is modified or the two files are untracked, stop and report to
  the user; do not start Phase 1.
- Module: repository
- Type: backend
- Skills to use: none
- Owned paths: none (read-only)
- Depends-on: none
- Covers: enables all ACs
- Known gotchas: the working tree held another session's uncommitted Project
  Context changes when this plan was written; never stash, reset or stage them.
- Risk: low
- Acceptance: the `git status` command prints nothing and `git ls-files`
  prints both paths.

### Phase 1 — Contracts (sequential)
#### T1 — Shared onboarding contracts and the `transportRetries` port field
- Action:
  1. In `server/src/vendor/shared/contracts/knowledge.ts` replace the
     `// ---- Onboarding ----` block (lines 28-47) with the shapes of the spec's
     "Shared types" section plus D-plan-1:
     `RepoIndexStatus = z.enum(['full','partial','degraded','failed'])`;
     `OnboardingSectionKind` (`architecture_overview`, `critical_paths`,
     `how_to_run`, `guided_reading`, `first_tasks`) and
     `ONBOARDING_SECTION_ORDER`; `OnboardingDegradedReason`
     (`index_not_full`, `no_rank`, `llm_failed`, `llm_timeout`,
     `llm_invalid_output`, `llm_unavailable`); `OnboardingPartialReason`
     (`soft_budget`, `graph_failed`, `parse_errors`, `no_files`);
     `OnboardingTourFile {path, why: string|null, rank, percentile, hotness}`
     (`hotness` is needed for AC-12); `OnboardingRunStep {command, note}`;
     `OnboardingFirstTask {title, scope, complexity: Low|Medium|High}`;
     `OnboardingFact {label, value}`; `OnboardingTourSection` (one shape:
     `kind, title, body, diagram|null, files, steps, tasks, facts`, arrays
     default `[]`, `tasks.max(3)`); `OnboardingTour` (every field of the spec
     table + `index_partial_reason`; `sections.length(5)`);
     `OnboardingViewState` (`unavailable`, `none`, `generating`, `ready`,
     `failed`); `OnboardingView {state, tour|null, stale, error|null}`;
     `OnboardingGenerateAccepted {state: 'generating'}`;
     `OnboardingNarrative` (model output: `architecture {body, diagram|null}`,
     `critical_paths {path, why}[]`, `how_to_run {command, note|null}[]`,
     `guided_reading {path, why}[]`, `first_tasks {title, scope, complexity}[]`,
     no length caps — D-plan-5); constants `ONBOARDING_BODY_MAX = 4000`,
     `ONBOARDING_REASON_MAX = 300`, `ONBOARDING_TASK_TITLE_MAX = 200`,
     `ONBOARDING_FIRST_TASKS_MAX = 3`. Update the file header comment.
  2. In `server/src/vendor/shared/adapters.ts` add to `StructuredRequest`:
     `transportRetries?: number` with a doc comment ("extra transport attempts
     after the first; unset = the provider's default; 0 = exactly one request").
  3. Update the barrel comment in `server/src/vendor/shared/index.ts:7`
     (`Onboarding` → `OnboardingTour`).
  4. Mirror the three files byte-for-byte into `client/src/vendor/shared/`.
  5. In `server/test/contracts.test.ts` replace the `Onboarding.parse` case
     with `OnboardingTour` cases: a valid 5-section tour parses; 4 sections,
     4 tasks and an unknown `degraded_reason` are rejected.
- Module: `@devdigest/shared` (server source + client mirror)
- Type: backend
- Skills to use: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/knowledge.ts`,
  `server/src/vendor/shared/adapters.ts`, `server/src/vendor/shared/index.ts`,
  `client/src/vendor/shared/contracts/knowledge.ts`,
  `client/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/index.ts`,
  `server/test/contracts.test.ts`
- Depends-on: T0
- Covers: AC-14, AC-19, AC-19a, AC-20, AC-28 (enables all)
- Known gotchas: the server copy is the source of truth, then mirror (root
  `AGENTS.md`); `IndexStatus` already exists in `contracts/platform.ts:298`
  (REC4); a schema and its inferred type share one PascalCase name; API JSON
  fields are `snake_case`. Some other vendor files are known to drift between
  the two copies (memory: pending shared mirror sync) — compare only the three
  owned files.
- Risk: medium (shared contract edit)
- Acceptance: in `server/`: `pnpm typecheck` passes and
  `pnpm exec vitest run test/contracts.test.ts` passes; in `client/`:
  `pnpm typecheck` passes; `diff server/src/vendor/shared/contracts/knowledge.ts client/src/vendor/shared/contracts/knowledge.ts`,
  same for `adapters.ts` and `index.ts`, print nothing.

### Phase 2 — Facts, adapters, domain, client data (parallel)
#### T2 — repo-intel facade reads for onboarding
- Action:
  1. `pipeline/rank.ts:49-52`: compute `rank: score * (1 + hotness)` with
     `hotness = 0` named; update the header comment. No `INDEXER_VERSION` bump.
  2. `types.ts`: add `RankedFileRow {path, pagerank, hotness, rank,
     percentile}`; `RepoFacts {languages: {name, files}[], manifests: string[],
     dependencies: string[], folders: {path, files}[], commands: {command,
     source}[], routes: {route, file}[]}`; optional `IndexState.hasState`,
     `filesBounded`, `partialReason: OnboardingPartialReason`-compatible union
     (declare the union locally in `types.ts`, same values); facade methods
     `getRankedFiles(repoId, n): Promise<RankedFileRow[]>` and
     `getRepoFacts(repoId): Promise<RepoFacts>`.
  3. `repository.ts`: `tryGetIndexState` sets `hasState: true`,
     `filesBounded` from `stats.bounded`, `partialReason` via the helper;
     new reads `getRankedRows(repoId, limit)` (`file_rank` all columns, order
     `rank DESC, file_path ASC`), `getIndexedPaths(repoId)` (distinct
     `file_rank.file_path`, falling back to distinct `symbols.path` when rank
     is empty), `getAllEndpoints(repoId)` (`file_facts` rows with a non-empty
     `endpoints`, ordered by path).
  4. `service.ts`: `getIndexState` fallback sets `hasState: false`,
     `filesBounded: 0`; `getRankedFiles` (flag off → `[]`; junk filter
     `isJunkPath`; over-fetch like `getTopFilesByRank`); `getRepoFacts`
     (flag off or no clone → empty lists; reads manifests in D-plan-4 order,
     root only, stop after 8 existing files, through the new head reader;
     caps: 30 dependency names, 30 folders, 40 routes, 20 commands, each
     string capped at 200 chars; never throws). `getTopFilesByRank` and
     `getCriticalPaths` keep their behaviour.
  5. `helpers.ts` (new, pure): `parsePackageJson` (dependency names,
     `scripts` → `npm run <name>` commands), `parsePyproject`,
     `parseRequirements`, `parseGoMod`, `parseCargoToml`, `parsePomXml`
     (artifactIds), `parseCompose` (service names → `docker compose up
     <service>`), `parseMakefile` (targets → `make <target>`), `dockerfileFacts`
     (presence only), `languagesByExtension(paths)`, `foldersWithCounts(paths,
     depth 2)`, `partialReasonFromStats(stats)` (`softBudgetReached` →
     `soft_budget`, `graphFailed` → `graph_failed`, non-empty `parseDegraded`
     → `parse_errors`, `reason: 'no_files'` → `no_files`). Line-based parsing
     only; no new dependency; malformed input returns empty lists.
  6. `pipeline/incremental.ts:275`: add `bounded: state.filesBounded ?? 0`
     to the stats it writes.
  7. `server/src/platform/clone-files.ts`: add
     `readCloneFileHead(clonePath, relPath, maxBytes)` that uses
     `resolveCloneFile` and reads at most `maxBytes` (file handle `read`), so
     a large manifest is never read whole.
  8. Tests: extend `server/test/repo-intel-rank-map.test.ts` — export a pure
     `rankOf(pagerank, hotness)` from `rank.ts`, assert
     `rankOf(0.2, 0.5) === 0.3`, and assert `rank === pagerank` for every row
     of `computeFileRank` (hotness 0); new `server/test/repo-intel-onboarding-reads.test.ts`
     (rank DESC / path ASC tie-break, junk exclusion, flag off → empty,
     `filesBounded`, `hasState`, `partialReason`, `getRepoFacts` with
     `vi.mock` of `clone-files.js` asserting the reader saw only D-plan-4 paths,
     at most 8 reads, `maxBytes` 65536, caps applied, no job enqueued);
     new `server/test/repo-intel-manifests.test.ts` (each parser, malformed
     input); extend `server/test/repo-intel-facade-degraded.test.ts` for the
     two new methods' degraded answers; an incremental case that keeps
     `bounded` in `server/test/indexer-pipeline.test.ts`.
- Module: server / repo-intel
- Type: backend
- Skills to use: onion-architecture, drizzle-orm-patterns, typescript-expert, security
- Owned paths: `server/src/modules/repo-intel/types.ts`,
  `server/src/modules/repo-intel/service.ts`,
  `server/src/modules/repo-intel/repository.ts`,
  `server/src/modules/repo-intel/helpers.ts`,
  `server/src/modules/repo-intel/constants.ts`,
  `server/src/modules/repo-intel/pipeline/rank.ts`,
  `server/src/modules/repo-intel/pipeline/incremental.ts`,
  `server/src/platform/clone-files.ts`,
  `server/test/repo-intel-rank-map.test.ts`,
  `server/test/repo-intel-onboarding-reads.test.ts`,
  `server/test/repo-intel-manifests.test.ts`,
  `server/test/repo-intel-facade-degraded.test.ts`,
  `server/test/indexer-pipeline.test.ts`
- Depends-on: T1
- Covers: AC-8, AC-11, AC-13, AC-19, AC-19a, AC-22 (facts for AC-3, AC-21)
- Known gotchas (repo-intel `AGENTS.md`, `INSIGHTS.md`): other modules use the
  facade only; every facade method degrades instead of throwing; a consumer
  never re-indexes; a partial index may have no `file_rank` rows (the soft
  budget empties rank, `pipeline/full.ts:212`); `REPO_INTEL_ENABLED` off makes
  reads empty; the clone is shallow so hotness is 0; paths in manifests are
  attacker-controlled — never follow a symlink out of the clone
  (`clone-files.ts` invariant); the walk only indexes JS/TS
  (`pipeline/walk.ts:101`), so `languages` comes from indexed paths only.
- Risk: medium
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`
  pass; `pnpm exec vitest run --exclude '**/*.it.test.ts' repo-intel indexer`
  passes, including the new files; `pnpm exec vitest run repo-intel-symbol-clamp.it.test` passes.

#### T3 — Adapters honour `transportRetries`
- Action: `OpenAIProvider.completeStructured` and
  `AnthropicProvider.completeStructured` pass
  `{ retries: req.transportRetries }` to `withRetry` when it is set
  (`server/src/adapters/llm/openai.ts:97`, `anthropic.ts:100`);
  `OpenRouterProvider.completeStructured` uses
  `maxAttempts: req.transportRetries + 1` for that call when set
  (`reviewer-core/src/llm/openrouter.ts:134-142`), keeping the constructor
  default otherwise. `complete()` is unchanged. Tests: new
  `server/test/llm-transport-retries.test.ts` (SDK client stubbed: a 500
  with `transportRetries: 0` → one request and the error is thrown; unset →
  retried as today); extend `reviewer-core/test/openrouter-transport.test.ts`
  ("transportRetries 0 → one attempt, onAttempt willRetry false").
- Module: server adapters + reviewer-core
- Type: core
- Skills to use: typescript-expert, onion-architecture
- Owned paths: `server/src/adapters/llm/openai.ts`,
  `server/src/adapters/llm/anthropic.ts`,
  `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/llm/attempts.ts`,
  `server/test/llm-transport-retries.test.ts`,
  `reviewer-core/test/openrouter-transport.test.ts`
- Depends-on: T1
- Covers: AC-14, AC-20
- Known gotchas: `reviewer-core` has no I/O outside `src/llm/`; the server
  imports `reviewer-core` source through a tsconfig alias, so a change there
  must pass `pnpm typecheck` in `server/`; reprompt (`maxRetries`) and
  transport retries are different loops — do not merge them; keep every other
  caller's behaviour (reviews rely on the 3 attempts).
- Risk: medium (shared provider used by reviews)
- Acceptance: in `reviewer-core/`: `npm run typecheck`, `npm run lint`,
  `npm test` pass; in `server/`: `pnpm typecheck`, `pnpm lint`, and
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` pass (no new failure
  against the `/run-plan` baseline).

#### T4 — Onboarding domain: skeleton, budget, grounding, prompt
- Action: create the pure core of the new module.
  - `server/src/modules/onboarding/constants.ts`: section order and titles,
    caps (10 reading files, 5 chains, 5 minimum kept), `INPUT_TOKEN_BUDGET =
    5000`, `OUTPUT_MAX_TOKENS = 3000`, `LLM_TIMEOUT_MS = 120_000`,
    `LLM_TEMPERATURE`, `PROVIDER_KEY` map (provider → secret name; do not
    import the conventions module's), `ONBOARDING_FEATURE_ID = 'onboarding'`.
  - `server/src/modules/onboarding/types.ts`: `OnboardingFacts` (index state
    summary, ranked files, chains, repo facts), `Skeleton`, `CallDecision`,
    `GenerationOutcome`, `GenerationLogRecord`, `StoredTourRow` (domain shape
    the repository returns; never a `$inferSelect` type).
  - `server/src/modules/onboarding/helpers.ts`:
    `decideCall(state, rankedCount)` (AC-19, AC-19a, D-plan-3);
    `buildSkeleton(facts)` → 5 sections in fixed order (Architecture: `facts`
    keys of D-plan-2; Critical paths: files of the chains with rank and
    percentile; How to run: commands; Guided reading: ranked files in facade
    order; First tasks: empty) with `why: null`;
    `fitToBudget(facts, count, budget)` trimming routes → dependency names →
    folders → commands, then reading path and chains down to 5 each, returning
    the trimmed facts and the estimate (AC-18);
    `groundNarrative(answer, skeleton, facts)` → merged sections + `dropped`
    count: keep a `why`/`note` only for a path/command present in the
    skeleton list, keep the skeleton's order (AC-16), keep a task only when
    `scope` is an indexed file or a folder prefix of indexed files, first 3
    valid (EC-12), apply text caps (D-plan-5), keep the diagram string as is
    (the client drops an invalid one, AC-17);
    `classifyLlmError(err, signal)` (REC5);
    `toTour(...)`, `toView(...)`, `toLogRecord(...)` (fields of AC-27, outcome
    `ok` or `skeleton:<reason>`, no prompt or file text, NFR-6).
  - `server/src/modules/onboarding/prompt.ts`:
    `buildOnboardingMessages(repoFullName, trimmedFacts)` — system text from
    `loadPrompt('onboarding.system.md', …)` (`server/src/platform/prompts.ts`),
    user text with every repository-derived list inside `wrapUntrusted()`
    (`@devdigest/reviewer-core`); follow `server/src/modules/conventions/prompt.ts`.
  - `server/src/prompts/onboarding.system.md`: rewrite for the five kinds of
    `OnboardingNarrative`; keep the untrusted-data rule and the Mermaid rules;
    "use only paths and commands from the facts; one-line reasons; at most 3
    first tasks with a scope from the facts; English".
  - Tests: `server/test/onboarding-helpers.test.ts` (every helper: AC-11
    order, AC-15 drop of an invented path, folder and command with the count,
    AC-16 reversed order, EC-12 four tasks → 3 valid, AC-18 500 routes under
    budget with the trim order and ≥ 5 reading/chains, AC-19/19a decisions,
    each REC5 mapping, log record fields and no prompt text);
    `server/test/onboarding-prompt.test.ts` (every fact list sits inside an
    untrusted block; an injected script name stays inside it).
- Module: server / onboarding (domain)
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/onboarding/constants.ts`,
  `server/src/modules/onboarding/types.ts`,
  `server/src/modules/onboarding/helpers.ts`,
  `server/src/modules/onboarding/prompt.ts`,
  `server/src/prompts/onboarding.system.md`,
  `server/test/onboarding-helpers.test.ts`,
  `server/test/onboarding-prompt.test.ts`
- Depends-on: T1. T4 does not import `repo-intel/types.ts`: `OnboardingFacts`
  declares its own plain input shapes (same fields as T2's `RankedFileRow`,
  `RepoFacts` and the used `IndexState` fields), so T2 and T4 run in parallel;
  T5 passes the facade results in (structurally compatible).
- Covers: AC-11, AC-14, AC-15, AC-16, AC-18, AC-19, AC-19a, AC-20, AC-21,
  AC-22, AC-27
- Known gotchas: `reviewer-core` `INSIGHTS.md` — untrusted text goes through
  `wrapUntrusted`, no keyword filtering; pure helpers take plain data, never a
  container or row type; the tokenizer is injected as a `count` function
  (`container.tokenizer`, port in `repo-intel/ports.ts`).
- Risk: medium
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`
  pass; `pnpm exec vitest run test/onboarding-helpers.test.ts test/onboarding-prompt.test.ts` passes.

#### T6 — Client data layer, navigation and messages
- Action:
  - `client/src/vendor/ui/nav.ts`: add `{ key: "onboarding-tour", label:
    "Onboarding Tour", icon: <an existing IconName from the ui icon registry>,
    href: "/repos/:repoId/onboarding" }` between `pulls` and `context`.
  - `client/src/components/app-shell/AppShell/helpers.ts:57`: match only
    `/repos/<id>/onboarding` (and sub-paths) for `onboarding-tour`; the add-repo
    page `/onboarding` gets no key. Tests in `helpers.test.ts`: both paths and
    the WORKSPACE order.
  - `client/src/lib/hooks/onboarding.ts`: `onboardingKeys`, `useOnboarding(repoId)`
    (GET, `refetchInterval` 2 s while `state === "generating"`),
    `useGenerateOnboarding()` (POST, sets `generating` in the cache, refetches
    on 409, `meta: { toastErrors: false }`), `isOnboardingRunning(error)`;
    follow `client/src/lib/hooks/conventions.ts`. Test
    `client/src/lib/hooks/onboarding.test.ts`.
  - `client/src/lib/onboarding.ts` (pure): `githubBlobUrl(owner, name, sha,
    path)` (each segment `encodeURIComponent`), `filesSubline(tour)` (X or
    X of Y), `allHotnessZero(files)`, `reasonMessageKey(reason)`,
    `partialReasonMessageKey(code)`, `formatCost`. Test
    `client/src/lib/onboarding.test.ts`.
  - `client/messages/en/onboardingTour.json`: every string of the spec's
    "Client text" section, the skeleton banner per reason, the partial
    reasons, the fact labels of D-plan-2, the missing-facts texts.
  - `client/src/test/fixtures/onboarding.ts`: fixture tours (narrative, each
    skeleton reason, partial, bounded, stale) used by T7 and T8 tests.
  - `client/src/lib/hooks/useCopyFeedback.ts`: `copy(text)` through
    `navigator.clipboard.writeText`, status `idle | copied | failed`, back to
    `idle` after 2 s (fake-timer test in `useCopyFeedback.test.ts`); used by
    T7 (run commands) and T8 (Share link).
- Module: client
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library, next-best-practices
- Owned paths: `client/src/vendor/ui/nav.ts`,
  `client/src/components/app-shell/AppShell/helpers.ts`,
  `client/src/components/app-shell/AppShell/helpers.test.ts`,
  `client/src/lib/hooks/onboarding.ts`, `client/src/lib/hooks/onboarding.test.ts`,
  `client/src/lib/onboarding.ts`, `client/src/lib/onboarding.test.ts`,
  `client/src/lib/hooks/useCopyFeedback.ts`,
  `client/src/lib/hooks/useCopyFeedback.test.ts`,
  `client/messages/en/onboardingTour.json`,
  `client/src/test/fixtures/onboarding.ts`
- Depends-on: T1
- Covers: AC-1, AC-2, AC-5, AC-8, AC-12, AC-24, AC-25, AC-26, AC-29 (strings for all UI ACs)
- Known gotchas (`client/AGENTS.md`, `INSIGHTS.md`): a component never writes
  a query key; no `lib/hooks` barrel; `messages/en/onboarding.json` belongs to
  the add-repo page — do not reuse it; namespaces load automatically from
  `messages/en/` (`src/i18n/request.ts`); Biome limits 150 lines and
  complexity 15 per function.
- Risk: low
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint` (no new error) and
  `pnpm test` pass, including the three new test files and `helpers.test.ts`.

### Phase 3 — Service and section components (parallel)
#### T5 — Onboarding service, repository, routes and registry
- Action:
  - `server/src/modules/onboarding/repository.ts`: `get(repoId):
    StoredTourRow | null`, `upsert(repoId, tour)` (insert … on conflict
    `repo_id` do update `json`, `generated_at`); the only writer of
    `onboarding`.
  - `server/src/modules/onboarding/service.ts` (`constructor(container,
    logger)`, logger = `app.log` passed from routes, as
    `project-context/service.ts:30`):
    - `view(workspaceId, repoId)`: repo checked with
      `container.reposRepo.getById` (404 otherwise); `unavailable` when no
      `clonePath` or `!state.hasState`; `generating` while in the static
      `running` map (tour = stored one); `failed` with the in-memory error when
      the last run ended in a server error after the stored tour; `ready` with
      `stale = tour.index_sha !== state.lastIndexedSha`; else `none`. Reads
      only the row and the index state (NFR-4).
    - `start(workspaceId, repoId)`: 404 / 409 `onboarding_unavailable` / 409
      `onboarding_running` (`new AppError(code, message, 409)` as conventions
      does); puts the repo in `running`; launches `run()` without awaiting and
      returns `{ done }` for tests; the route answers 202
      `{state: 'generating'}`.
    - `run()`: read facts through the facade (index state with SHA at start,
      `getRankedFiles`, `getCriticalPaths`, `getRepoFacts`); `decideCall`;
      when a call is due, resolve the model (`featureModelOverride(ws,
      'onboarding')` ?? `FEATURE_MODELS` default; no fallback to another
      provider), check the provider key through `container.secrets` (missing →
      `llm_unavailable`, 0 calls), `fitToBudget` with
      `container.tokenizer`, one `completeStructured` with `schema:
      OnboardingNarrative`, `maxRetries: 0`, `transportRetries: 0`,
      `timeoutMs` and `signal: AbortSignal.timeout(LLM_TIMEOUT_MS)`,
      `maxTokens: OUTPUT_MAX_TOKENS`; `groundNarrative`; on error
      `classifyLlmError` (llm_calls 1); store via `upsert` (a skeleton replaces
      a narrative, AC-23); write exactly one `logger.info(toLogRecord(...),
      'onboarding generation')`; a thrown unexpected error is kept as the
      repo's last error and logged; a write that fails because the repo was
      deleted ends the run without a tour (EC-9); `finally` removes the repo
      from `running`.
  - `server/src/modules/onboarding/routes.ts`: `GET /repos/:repoId/onboarding`
    → `OnboardingView`; `POST /repos/:repoId/onboarding/generate` → 202
    `OnboardingGenerateAccepted`; Zod `params` with `repoId` uuid, response
    schemas, `getContext()` for the workspace.
  - `server/src/modules/index.ts`: import and register `onboarding`.
  - Tests: `server/test/onboarding-service.test.ts` (unit, `ContainerOverrides`
    with a fake `repoIntel`, `MockLLM` from `src/adapters/mocks.ts`, a fake
    secrets provider and a logger fake: AC-13 no job enqueued, AC-14, AC-18
    log estimate, AC-19, AC-19a, AC-20 four reasons, AC-27 one record);
    `server/test/onboarding.it.test.ts` (disposable Postgres: AC-3, AC-5,
    AC-6, AC-9, AC-23, AC-28, 404 for a repo of another workspace).
- Module: server / onboarding
- Type: backend
- Skills to use: fastify-best-practices, onion-architecture, drizzle-orm-patterns, zod, security
- Owned paths: `server/src/modules/onboarding/service.ts`,
  `server/src/modules/onboarding/repository.ts`,
  `server/src/modules/onboarding/routes.ts`, `server/src/modules/index.ts`,
  `server/test/onboarding-service.test.ts`, `server/test/onboarding.it.test.ts`
- Depends-on: T1, T2, T3, T4
- Covers: AC-3, AC-5, AC-6, AC-9, AC-13, AC-14, AC-18, AC-19, AC-19a, AC-20,
  AC-23, AC-27, AC-28
- Known gotchas (`server/AGENTS.md`, `INSIGHTS.md`): services receive the
  `Container`; a service returns the contract type mapped by a helper; routes
  do not reshape; an id from the URL is resolved in the caller's workspace
  first (the `onboarding` table has no `workspace_id`); secrets only through
  `SecretsProvider`; run state is in memory (single API instance); a
  provider's error text is never shown or logged verbatim (Untrusted inputs);
  `container.llm(id)` throws `ConfigError` when the key is missing; a test
  that touches the database is `*.it.test.ts` and starts its own Postgres.
- Risk: high (background run, one-call guarantee)
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`
  pass; `pnpm exec vitest run test/onboarding-service.test.ts` passes;
  `pnpm exec vitest run onboarding.it.test` passes (Docker); the full unit
  suite shows no new failure against the baseline.

#### T7 — Tour section components
- Action: create the route-private section components under
  `client/src/app/repos/[repoId]/onboarding/_components/`, each a folder with
  `Name.tsx`, `Name.test.tsx`, `index.ts` (and `styles.ts` / `helpers.ts`
  when needed), ≤ 150 lines per component:
  - `TourSectionCard`: collapsible card, open by default, header button with
    `aria-expanded`, toggles on click, Enter and Space; section `id` for the
    table of contents (AC-7, AC-10).
  - `ArchitectureSection`: narrative via `MarkdownBody`
    (`@/components/markdown-body`), diagram via `MermaidDiagram` (hidden when
    invalid, text kept, AC-17); skeleton facts list; missing-facts text (AC-22).
  - `FileListSection` (critical paths and reading path): path link to
    `githubBlobUrl` with `target="_blank"` and `rel="noopener noreferrer"`,
    Open button for critical paths (AC-24), percentile, `why` when present,
    the hotness note when `allHotnessZero` (AC-12), long path truncated with
    the full path in `title` (EC-22), missing-facts text.
  - `RunStepsSection`: commands with note and a copy button; copy uses the
    command only, "Copied" ~2 s in a polite live region, "Copy failed" when
    the clipboard rejects (AC-25, EC-21, NFR-5). The copy-with-feedback hook
    has two consumers (this section and T8's Share link), so it lives in
    `client/src/lib/hooks/useCopyFeedback.ts` — owned and tested by T6.
  - `FirstTasksSection`: up to 3 tasks with title, scope and complexity;
    "Not available without the model" for a skeleton; missing text for 0 valid
    tasks (AC-21, AC-22, EC-12).
- Module: client
- Type: ui
- Skills to use: react-best-practices, frontend-architecture, react-testing-library, security
- Owned paths: `client/src/app/repos/[repoId]/onboarding/_components/TourSectionCard/`,
  `client/src/app/repos/[repoId]/onboarding/_components/ArchitectureSection/`,
  `client/src/app/repos/[repoId]/onboarding/_components/FileListSection/`,
  `client/src/app/repos/[repoId]/onboarding/_components/RunStepsSection/`,
  `client/src/app/repos/[repoId]/onboarding/_components/FirstTasksSection/`
- Depends-on: T6
- Covers: AC-7, AC-10, AC-12, AC-17, AC-21, AC-22, AC-24, AC-25
- UI states each section handles: narrative, skeleton (each reason), empty
  facts, long text.
- Known gotchas: markdown renders without raw HTML (`MarkdownBody` restricts
  links to http/https); model and repository text is rendered as text, never
  HTML; user-facing text only from `onboardingTour.json`; import UI
  primitives from `@devdigest/ui`.
- Risk: medium
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint` (no new error),
  `pnpm test` pass, including the five new `*.test.tsx` files.

### Phase 4 — Page shell, then docs (sequential)
#### T8 — Onboarding page and view
- Action: `client/src/app/repos/[repoId]/onboarding/page.tsx` (thin entry
  rendering `OnboardingView`), and under `_components/`:
  - `OnboardingView`: reads `useOnboarding`, renders inside `AppShell` with
    crumb `<owner/repo> › Onboarding Tour`; states: loading (`Skeleton`),
    error (`ErrorState`), `unavailable` (empty text, no Generate, AC-3),
    `none` (Generate onboarding tour + one-call line, AC-4), `generating`
    ("Generating…", buttons disabled, AC-5, AC-6), `failed` (message +
    Regenerate), `ready` (banners, header, table of contents, the five
    sections in `ONBOARDING_SECTION_ORDER` using T7 components).
  - `TourHeader`: "Onboarding for <name>" (accent monospace), subline from
    `filesSubline` + relative time + model · cost or "no model call" (AC-7,
    AC-8, AC-29), Regenerate and Share link (copies `location.href`, Copied
    ~2 s in a polite live region, Copy failed, AC-26).
  - `TourToc`: "On this page" list of the five sections; click scrolls to the
    section id (AC-10).
  - `TourBanners`: stale notice (AC-9), partial notice with the worded reason
    (AC-19a), skeleton banner per reason with Regenerate (AC-21).
  Tests: `OnboardingView.test.tsx`, `TourHeader.test.tsx`, `TourToc.test.tsx`,
  `TourBanners.test.tsx` with the T6 fixtures and a mocked hook.
- Module: client
- Type: ui
- Skills to use: react-best-practices, frontend-architecture, react-testing-library, next-best-practices
- Owned paths: `client/src/app/repos/[repoId]/onboarding/page.tsx`,
  `client/src/app/repos/[repoId]/onboarding/_components/OnboardingView/`,
  `client/src/app/repos/[repoId]/onboarding/_components/TourHeader/`,
  `client/src/app/repos/[repoId]/onboarding/_components/TourToc/`,
  `client/src/app/repos/[repoId]/onboarding/_components/TourBanners/`
- Depends-on: T6, T7 (and T5 for the end-to-end check in the running app,
  which is the demo step, not this task)
- Covers: AC-1, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-19a,
  AC-21, AC-26, AC-29
- UI states: loading, error, unavailable, none, generating, failed, ready
  (narrative), ready (skeleton, each reason), ready + stale, ready + partial.
- Known gotchas: `page.tsx` holds no state or hooks; the only Server Component
  is the root layout; every screen renders inside `AppShell` with `crumb`;
  a component used by two routes moves to `src/components/` (none here).
- Risk: medium
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint` (no new error),
  `pnpm test` pass, including the four new test files.

#### T9 — Documentation and insights
- Action: `server/README.md` (the two routes, the `onboarding` feature-model
  setting, the log line fields); `server/src/modules/repo-intel/README.md`
  (facade methods `getRankedFiles`, `getRepoFacts`, `IndexState` fields);
  `client/README.md` (route map: `/repos/:repoId/onboarding`); dated
  append-only entries in `server/INSIGHTS.md`,
  `server/src/modules/repo-intel/INSIGHTS.md`, `client/INSIGHTS.md` and
  `reviewer-core/INSIGHTS.md` for what the code does not show (incremental
  used to drop `bounded`; `transportRetries` vs `maxRetries`; OpenRouter
  ignores `timeoutMs`; the add-repo `/onboarding` path vs the tour).
- Module: docs
- Type: backend
- Skills to use: engineering-insights, mermaid-diagram
- Owned paths: `server/README.md`, `server/src/modules/repo-intel/README.md`,
  `client/README.md`, `server/INSIGHTS.md`,
  `server/src/modules/repo-intel/INSIGHTS.md`, `client/INSIGHTS.md`,
  `reviewer-core/INSIGHTS.md`
- Depends-on: T2, T3, T5, T8
- Covers: AC-27, AC-30 (documents how to check them)
- Known gotchas: INSIGHTS files are append-only; never rewrite entries.
- Risk: low
- Acceptance: `git diff --stat` lists only the owned `.md` files for this
  task; each INSIGHTS file gains entries only below its last line
  (`git diff` shows no removed lines).

### Dependency DAG
```mermaid
flowchart LR
  T0 --> T1
  T1 --> T2
  T1 --> T3
  T1 --> T4
  T1 --> T6
  T2 --> T5
  T3 --> T5
  T4 --> T5
  T6 --> T7
  T7 --> T8
  T6 --> T8
  T2 --> T9
  T3 --> T9
  T5 --> T9
  T8 --> T9
```
Phase 2 runs T2, T3, T4, T6 at once (no shared Owned paths); Phase 3 runs T5
and T7 at once; T8 follows T7; T9 closes. Hotspot owners: shared + mirror →
T1; `server/src/modules/index.ts` → T5; `client/src/vendor/ui/nav.ts` and
the i18n file → T6; `container.ts` and `adapters/mocks.ts` are not touched
(the onboarding service needs no new port: `MockLLM` and `repoIntel` are
already overridable).

## Testing strategy
`/run-plan` records the baseline with these commands before T1:
- `server/`: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` ·
  `pnpm exec vitest run .it.test` (Docker; each file starts its own Postgres,
  never the development database).
- `reviewer-core/`: `npm run typecheck` · `npm run lint` · `npm test`.
- `client/`: `pnpm typecheck` · `pnpm lint` · `pnpm test`.
Every task runs its own Acceptance; T3 and T1 also run the other packages'
typecheck as listed. AC-30 (course check: one call and a non-null
`cost_usd` in the log for an unfamiliar TypeScript repository) is the spec's
Verification scenario, run by the user with the `demo-video` skill after the
plan is done; it is not run by an implementer because it needs the live app
and a real model key.

## Risks & mitigations
- R-1: Project Context not committed when `/run-plan` starts → T0 stops the
  run (nav, module registry, contracts test, `MarkdownBody` would collide).
- R-2: `transportRetries` changes a provider every review uses → unset keeps
  today's behaviour; T3 runs the full server unit suite and reviewer-core
  tests against the baseline.
- R-3: an unfamiliar non-JS repository has no indexed files → always a
  skeleton (`no_rank`); the Verification scenario uses a TypeScript repository
  (spec step 1). Noted for spec-creator, not built around.
- R-4: OpenRouter returns `costUsd` null for an unknown model → `cost_usd`
  null in the log; AC-30 expects non-null, so the demo uses the default
  OpenRouter model whose `usage.cost` is returned.
- R-5: the token estimate (tiktoken) differs from the provider's count →
  the budget is an estimate as the spec states; the log keeps both.
- R-6: fire-and-forget run outlives a test → `start()` returns `done`; tests
  await it.

## Out of scope
- Churn-based hotness, auto-generation, tour history, share links beyond the
  page URL, an in-app file viewer, editing the tour, other languages (spec
  Non-goals).
- Syncing the other drifted `vendor/shared` files and a whole-folder mirror
  test (a pending item of its own).
- Indexing non-JS/TS languages.

## Red-flags check
- [x] Spec was ready (approved, no open [NEEDS CLARIFICATION]); no requirement added, dropped or reworded
- [x] No spec file created or edited
- [x] Execution mode chosen (or set by the user) with its reason, and the plan shaped for it
- [x] Every task has a `Covers:` line; every AC of the spec is covered by a task and a test
- [x] Dependencies form a DAG (no cycles)
- [x] Concurrent tasks have non-overlapping Owned paths
- [x] Each hotspot file (container, modules/index, mocks, shared + mirror, i18n) has one owner task
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts without an explicit callout
