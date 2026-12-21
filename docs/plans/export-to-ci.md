# Export to CI — Implementation Plan

## Overview
Implement the four-step agent export wizard, a GitHub installation PR and authenticated pull-based CI history.
Spec: `specs/2026-12-20-export-to-ci.md` (SPEC-2026-12-20-export-to-ci, approved).

## Execution mode
Single-agent, sequential, as requested. Final orchestrator H-1–H-4 decisions override historical debate gates. No commits, installs, live services, Docker or model calls.

## Decisions
Port the finish reference into this fork, preserving onion boundaries and i18n. Only GitHub Actions is enabled. Keep the existing shared manifest. Read the complete prebuilt runner through an injectable reader. Keep `agent_runs` authoritative; CI metadata links to it. Use existing dependencies and one generated schema migration.

## Phased tasks
### T1 — Contracts and export helpers
- Type: backend. Depends-on: none. Covers: AC-2–AC-7, AC-10–AC-15.
- Owned paths: `server/src/vendor/shared/contracts/eval-ci.ts` and client mirror; `server/src/modules/ci/{constants,manifest,slug,workflow,helpers,ports,types}.ts`; `server/test/ci-helpers.test.ts`.
- Action: retain manifest schema, add export/history fields, bounded configuration validation, safe workflow and complete bundle reader contract. Disabled alternative targets reject at the API.
- Skills: zod, onion-architecture, fastify-best-practices, invariant-closure.
- Acceptance: helper tests cover missing/chunk bundle reads, manifest, workflow security and sibling override mutations; both typechecks.

### T2 — GitHub and persistence capabilities
- Type: backend. Depends-on: T1. Covers: AC-8–AC-9, AC-16–AC-19, AC-22.
- Owned paths: `server/src/adapters/github/**`, `server/src/adapters/mocks.ts`, shared `adapters.ts` and client mirror, `server/src/platform/container.ts`, `server/src/db/schema/ci.ts`, new generated migration, additive methods in `server/src/modules/reviews/repository.ts` and `repository/ci.repo.ts`, `server/src/modules/ci/repository.ts`.
- Action: authenticated Actions/artifact reads, non-force atomic managed commits, terminal CI run writer and linked provenance with workspace checks. Wire through container.
- Skills: onion-architecture, drizzle-orm-patterns, security.
- Acceptance: typecheck and architecture lint; DB transaction/concurrency read-back handed to orchestrator.

### T3 — CI service and routes
- Type: backend. Depends-on: T2. Covers: AC-3–AC-5, AC-7–AC-10, AC-16–AC-22.
- Owned paths: `server/src/modules/ci/**`, `server/src/modules/index.ts`.
- Action: assemble files, install PR, list installations, bounded authenticated refresh and canonical CI history. No raw inbound result endpoint.
- Skills: fastify-best-practices, onion-architecture, zod.
- Acceptance: server typecheck, lint, architecture lint and unit suite.

### T4 — Wizard, agent tab and CI Runs
- Type: ui. Depends-on: T3. Covers: AC-1–AC-3, AC-6–AC-10, AC-15, AC-19–AC-22.
- Owned paths: `client/src/app/ci/**`, agent `CiTab/**`, agent editor/tab registration, `client/src/lib/hooks/{ci,ci-runs}.ts`, `client/messages/en/ci.json`, navigation registration.
- Action: Target/Preview/Configure/Install, editable workflow, ZIP and PR actions; loading/error/empty/pending states, policy update and history.
- Skills: frontend-architecture, react-best-practices, next-best-practices.
- Acceptance: client typecheck/lint/tests. Browser checks deferred by common brief. No new UI test files; update existing tests if affected.

### T5 — Acceptance and insights
- Type: backend/ui. Depends-on: T4. Covers: AC-1–AC-22.
- Owned paths: prior task paths for bounded fixes; `server/INSIGHTS.md`, `client/INSIGHTS.md`.
- Action: architecture-reviewer then plan-verifier pass, at most two consolidated fix rounds; final package checks, byte-identical contracts, record evidence and limitations.
- Skills: engineering-insights, invariant-closure.
- Acceptance: quote all required package results, retain AC traceability and unresolved external proofs.

## AC coverage
| ACs | Tasks | Evidence |
|---|---|---|
| 1–2 | T1,T4 | wizard code, existing client suite |
| 3–7 | T1,T3,T4 | helper tests and export paths |
| 8–10 | T2,T3,T4 | adapter/service, ZIP; remote proof deferred |
| 11–15 | T1,T4 | emitted workflow helper tests; runner belongs to prerequisite |
| 16–19 | T2,T3 | validation helpers and repository; DB proof deferred |
| 20–22 | T2,T3,T4 | history DTO, policy and installations; browser proof deferred |

## Invariants and mutation matrix
Trusted: studio workspace, saved agent, merged base bundle, GitHub authenticated API. Untrusted: PR text/head files, request IDs, artifact bytes, stale requests. A workflow writer is outside the config-swap guarantee (H-4).

| Record | Path to final consumer | Mutations / acceptance |
|---|---|---|
| CI-TRUST-1 | saved config → export → base runner → GitHub artifact → ingest → history | unsafe workflow override, alternate event/permission/secret, missing bundle/chunk, wrong repository/PR/SHA/agent, malformed ZIP/counts; test pure validators; live runner proof deferred |
| CI-INSTALL-1 | preview → atomic managed commit → PR → pending installation | changed config, foreign branch, ref race, duplicate request, PR failure; no force push; remote recovery proof deferred |
| CI-HISTORY-1 | authenticated result → owner run write + metadata → repeat read → UI | cross-workspace IDs, repeated/concurrent identity, changed counts, missing metrics, transaction failure, restart; unique identity and one transaction; DB proof deferred |

All three remain UNVERIFIED for independent end-to-end closure until orchestrator acceptance; passing unit tests is not certification.

## Verification
Server: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`, `pnpm exec vitest run --exclude '**/*.it.test.ts'`.
Client: `pnpm typecheck`, `pnpm lint`, `pnpm test`.
Inspect test setup before execution. No integration, e2e, Docker, live browser, paid calls, git mutations or dependency changes.

## Risks / out of scope
Runner build must be supplied at runtime. No non-GHA generators, webhook, independent workflow attestation, branch-protection automation, runner edits or multi-agent review edits. See final Known limits in spec.

## Build-stage acceptance record — 2026-12-20

Snapshot: uncommitted changes over `e9fe98dcee5850d3dd7af35e8ba6cb1eb302e757`. No git writes were performed.

- T1–T4 implemented. T5 architecture and plan-verifier passes performed sequentially on this diff; no remaining written architecture-rule violations found. One consolidated correction round addressed type-only client imports, warning-free new code, nullable artifact dates and ownership recovery when the managed branch was deleted after merge. Final UI review also reset prior installation success when regenerating a preview.
- Ports are CI-local (`server/src/modules/ci/ports.ts`), injected through Container with mocks. No change to existing shared adapter signatures or Octokit callers was needed.
- Migration `0020_fine_tag.sql` was generated once for installation metadata and unique execution provenance. Existing SQL migrations were not edited. The generator updated its journal and added a snapshot. Nothing was migrated or seeded.
- Server: `pnpm typecheck` exit 0; `pnpm lint`: `Checked 357 files in 46ms. No fixes applied.` / `Found 169 warnings.` (baseline); `pnpm lint:arch`: `no dependency violations found (266 modules, 789 dependencies cruised)`; unit suite: `Test Files 72 passed (72)` / `Tests 884 passed (884)`.
- Client: typecheck/lint/unit suite run on the finished implementation; `Tests 1020 passed (1020)` / `Test Files 139 passed (139)`. Lint retains 131 baseline warnings. Focused lint of changed source has no new warnings (the only two server diagnostics are unchanged container getters).
- Byte-identical shared contract confirmed with `cmp`; whitespace checked with `git diff --check`. The seven CI helper tests cover bundle omissions, configuration mutations, identity mutations, bounded counts and archive handling. ZIP output independently round-tripped with Python zipfile: three entries, CRCs, UTF-8 and empty memory.
- Test setup inspected: unit setup redirects DATABASE_URL to refused loopback port 1; runs additionally set DOTENV_CONFIG_PATH=/dev/null. No Compose resources, containers, volumes, development services or databases were used or changed.
- Engineering insights reviewed/deduplicated: the observed client shared-import restriction is already documented; no duplicate or code-obvious entry was appended.
- Full `verify:l06` includes a Docker integration file and was not run under the common brief. Its unit components ran within the server unit suite. No browser, e2e, integration, real GitHub install/refresh, model execution or runner build was run.

### Traceability

`S` below is `server/src/modules/ci/`; `W` is `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/ExportWizard/`.

| AC | Evidence | Build-stage status |
|---|---|---|
| AC-1 | W/ExportWizard.tsx:12; W/hooks/useExportWizard.ts:7 | Implemented; browser not checked |
| AC-2 | W/ExportWizard.tsx:10; S/service.ts:16 | Implemented |
| AC-3 | S/service.ts:24; W/PreviewStep.tsx:7 | Implemented; live bundle needs runner build |
| AC-4 | S/manifest.ts:33; S/service.ts:20 | Helper checks pass |
| AC-5 | S/bundle.ts:7; server/test/ci-helpers.test.ts:14 | Fake-reader regression passes |
| AC-6 | W/ConfigureStep.tsx:10; S/workflow.ts:4 | Implemented |
| AC-7 | S/workflow.ts:71; S/service.ts:46 | Mutation checks pass |
| AC-8 | server/src/adapters/github/ci.ts:45 | Implemented; GitHub proof deferred |
| AC-9 | server/src/adapters/github/ci.ts:33 | Guarded updates/retry implemented; destination snapshot and distributed recovery excluded by final limits |
| AC-10 | W/hooks/useExportWizard.ts:34; W/zip.ts:38 | ZIP helper round-trip passes |
| AC-11 | S/workflow.ts:4 | Generated-template checks pass |
| AC-12 | S/workflow.ts:24 | Base-only template implemented; workflow-writer exclusion is accepted |
| AC-13 | S/workflow.ts:21 | Fork/secret references checked; live secret handling is runner acceptance |
| AC-14 | S/workflow.ts:44 | Runner executes directly; grounding/diff/publication proof belongs to runner owner |
| AC-15 | S/workflow.ts:49; W/ConfigureStep.tsx:25 | Runner gate/upload and required-check guidance wired; live run deferred |
| AC-16 | S/ingest.ts:10; S/helpers.ts:45; server/src/adapters/github/ci.ts:123 | Authenticated metadata checks implemented; independent attestation excluded |
| AC-17 | server/src/modules/reviews/repository/ci.repo.ts:17; S/repository.ts:53 | Canonical CI run/read-back implemented; DB proof deferred |
| AC-18 | S/ingest.ts:33; S/repository.ts:38; server/src/db/schema/ci.ts:42 | Unique transactional import implemented; concurrency/rollback proof deferred |
| AC-19 | S/archive.ts:5; S/ingest.ts:48 | Archive mutations pass; degraded history implemented |
| AC-20 | client/src/app/ci/_components/CiRunsView/CiRunsView.tsx:12; RunsTable.tsx:6 | Implemented; browser not checked |
| AC-21 | client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.tsx:15 | Implemented; live policy save not checked |
| AC-22 | S/ingest.ts:14; S/repository.ts:53; CiTab.tsx:41 | Historical policy and PR state implemented; full drift reconciliation excluded |

### Consolidated invariant closure handoff

| Finding | General invariant / threat boundary | Regression and sibling evidence | Final-consumer proof | Verdict |
|---|---|---|---|---|
| CI-TRUST-1 | Base reviewer configuration, authenticated repository/SHA and grounded runner result; workflow writers excluded by H-4 | ci-helpers: permissions/event/command/expression edits; repository/head/base/fork/workflow mutations | Emitted workflow checked; actual Actions run/publication and runner semantics not executed | UNVERIFIED end to end |
| CI-INSTALL-1 | Accepted bytes reach one managed commit without force-pushing foreign data; authenticated maintainer intent | Canonical override/revision validation; managed marker, tree collision and non-force update inspection; ZIP round-trip | Real remote tree, PR failure/retry and concurrent branch race left to orchestrator | UNVERIFIED end to end |
| CI-HISTORY-1 | One canonical run plus immutable provenance per workspace/repository/run/attempt | Count/metric/archive mutations; unique execution index and unit-of-work inspection | Isolated DB rollback/restart/concurrency and rendered persisted history left to orchestrator | UNVERIFIED end to end |

Adversarial pass checked alternate workflow-edit routes, combined field/count corruption, wrong identity, archive expansion and managed-branch deletion/recreation. This is not independent live acceptance and does not certify the three invariants.
