# Spec: Multi-Agent Review
Spec ID: SPEC-2026-12-20-multi-agent-review
Status: debated — decisions resolved; implementation and runtime acceptance pending
Supersedes: none

## Problem and user

A reviewer needs to choose several specialists for one PR, compare their findings without losing attribution, inspect each run, and revisit the comparison. This is worktree A of the L07 assignment; Export to CI is worktree B.

### Sources and current-system evidence

Inspected checkout: `e9fe98dcee5850d3dd7af35e8ba6cb1eb302e757`, with this untracked spec present at debate entry and no tracked changes. Evidence describes this snapshot, not a running application.

- Requirements: supplied `brief-A.md` and `brief-common.md`; course assignment at `/Users/marie/.claude/projects/-Users-marie-WebstormProjects-dev-digest/66e1ee33-372c-4ad8-84b6-1d46fdf8ccb6/tool-results/mcp-hearthbot-blob-1797824192604-z770m3.md`, sections “Part 2” and the Multi-Agent Review prompts. The common brief authorizes simple decisions without clarification; this invocation is STAGE=debate and edits only this spec.
- Reference: `upstream/lesson-7-lab/multiagents-finish`, particularly `specs/2026-07-08-multi-agent-review.md`, `docs/plans/multi-agent-review.md`, `server/src/modules/reviews/multi-agent-service.ts`, `multi-agent-conflicts.ts`, and the MultiAgentLanding and ConfigureRun client components. The reference supplies interaction and layout decisions, not an interchangeable implementation.
- Existing review entry point accepts one agent or all enabled agents (`server/src/modules/reviews/service.ts:45`, `routes.ts:27`). It creates child runs before background execution (`service.ts:130`). Arbitrary selected sets need an addition.
- **Execution discrepancy:** shared diff and intent preparation and isolated failures exist, but the agent loop is sequential (`server/src/modules/reviews/run-executor.ts:179`). Parallel fan-out must be added within this executor; do not build a second review engine.
- **Grouping discrepancy:** no cross-agent match helper was found by searches of `server/src`, `reviewer-core/src`, and `client/src`. The reference's `multi-agent-conflicts.ts` matches only file/range, omitting the assignment's similar-gist condition. This spec retains the assignment's condition with a small deterministic approximation (D-3).
- Parent-run persistence is a four-field stub without child membership (`server/src/db/schema/runs.ts:57`); result schemas already exist (`server/src/vendor/shared/contracts/observability.ts:28`). Existing reviews carry `agent_id` and `run_id`, and findings carry `review_id` (`contracts/review-api.ts:17`). Preserve this chain.
- The trace drawer is currently PR-route-private; its hook switches from SSE to persisted trace according to run status (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/hooks/useDrawerRun.ts:35`). The new route does not exist in this checkout. Cross-route reuse requires a narrowly scoped shared-component extraction, recorded below.
- L06 is functional here: finding draft route (`server/src/modules/eval/routes.ts:41`), eligibility and conflict errors (`service.ts:212`), and the PR's `FindingCard/EvalCaseButton.tsx:73`. Unlike the older reference, Turn into eval case must work.
- Null cost means unknown, not free (`server/src/db/schema/runs.ts:24`). Restart recovery already marks orphaned runs failed (`server/src/modules/reviews/repository/run.repo.ts:144`). Run deletion also deletes its reviews and findings (`run.repo.ts:75`).

## Goals / Non-goals

Goals: selected-agent launch from either entry point; persistent comparison identity; real parallel execution; honest estimates and live outcomes; two result layouts; deterministic grouping without destructive deduplication; reuse of trace and L06 actions; latest-run navigation.

Non-goals: Compose Review, publishing findings, new reviewer prompts or grounding rules, embeddings or model-based grouping, Memory/Learn backend, per-agent analytics, scheduling, aggregate SSE, distributed execution, automatic retry of paid reviews, a new CI pipeline, or worktree B's implementation. A dedicated all-history browser and automatic run resumption after restart are not required.

## User stories

- US-1: As a reviewer, I want to choose exactly the agents to run on a PR and see an approximate price and duration before starting.
- US-2: As a reviewer, I want one durable comparison that I can open from global navigation or the PR after a reload.
- US-3: As a reviewer, I want live progress, independent failures, and each agent's trace so I can understand the outcome.
- US-4: As a reviewer, I want Columns and Tabs + detail so I can compare specialists and triage their original findings.
- US-5: As a reviewer, I want grouped matches and explicit disagreements so I can distinguish consensus, different severity, and missing flags.
- US-6: As the CI feature maintainer, I want stable finding-to-review-to-agent/run attribution so ingest can preserve the same meaning.

## Acceptance criteria (EARS)

- AC-1: WHEN the PR run control opens, the system shall show “Pick agents to run” with enabled-agent checkboxes, names, descriptions when present, and per-agent time/cost hints, replacing the one-or-all dropdown.
  Observable: selectable subset and “Configure agents…” link to `/agents`. Covers: US-1.
- AC-2: WHEN Configure run opens, the system shall offer a repository/PR choice and the same agent selection, defaulting to all enabled agents without persisting the selection between sessions.
  Observable: PR and agent controls; no model call on opening or changing selection. Covers: US-1.
- AC-3: WHILE the PR is missing, no agent is selected, or submission is pending, the system shall disable “Run multi-agent review (N)” and show the applicable reason.
  Observable: N equals selection count; double-click during a pending request sends one launch; closing configuration sends none. Covers: US-1.
- AC-4: WHEN the selection changes, the system shall recompute its approximate parallel duration as the maximum selected-agent estimate and cost as their sum without another estimate request.
  Observable: fully known values use “≈ …s · $… · parallel fan-out”; unknown values follow D-2 and never appear as zero. Covers: US-1.
- AC-5: WHEN a valid selection is submitted from either entry point, the system shall return one durable multi-run identity with exactly one distinct child run per selected agent before model execution completes.
  Observable: response contains the selected target IDs; reopening that identity returns only those children. Both entry points navigate to the returned canonical comparison URL after success and invalidate the existing PR run-state query keys. Covers: US-1, US-2, US-6.
- AC-6: IF the request contains no agents, duplicate IDs, malformed IDs, disabled agents, or an inaccessible PR/agent, THEN the system shall reject the whole launch before creating a parent, child, or paid call.
  Observable: errors in Contracts; no partial selection accepted and no partial persisted launch. Covers: US-1, US-6.
- AC-7: WHEN preparation succeeds for multiple selected agents, the system shall execute their independent contexts concurrently using the same prepared diff and intent.
  Observable: two controllably delayed agent calls overlap; one agent's output is never another agent's input. Covers: US-3.
- AC-8: IF one agent fails or is cancelled, THEN the system shall preserve its status and available error/trace while allowing siblings to complete; shared diff-preparation failure shall fail every still-active child without invoking reviewers, preserving already-terminal children.
  Observable: mixed success/failure comparison, or all-failed pre-work result; successful findings remain accessible. Cancellation during preparation stays cancelled if preparation later fails. A late model response cannot revive a cancelled, restart-failed, or deleted run or persist its findings; siblings keep their own outcome. Covers: US-3.
- AC-9: WHEN a multi-run is read after reload or API restart, the system shall reconstruct it from persisted membership and child outcomes, respecting existing restart recovery.
  Observable: no association inferred from timestamps, current agent enablement, or “latest review”; orphaned children become failed rather than fabricated successes. Covers: US-2, US-6.
- AC-10: WHEN global Multi-Agent Review navigation opens, the system shall show the latest workspace multi-run and “Start new review”, or first-run configuration when none exists.
  Observable: latest lookup is read-only; loading and failure do not masquerade as no history. Covers: US-2.
- AC-11: WHEN the PR has a prior multi-run, the system shall offer a link to that PR's latest multi-run with its exact identity in the URL.
  Observable: opening another PR or creating another run does not change an already-linked comparison. Covers: US-2.
- AC-12: WHEN Columns is selected, the system shall show one column per retained child with agent name, status, actual available cost, findings, live log, and “View trace”.
  Observable: running/done/failed/cancelled remain distinct; null cost is “—”; one failure does not hide other columns. Covers: US-3, US-4.
- AC-13: WHILE children are active, the system shall consume their existing SSE logs and refresh persisted outcomes independently of stream health.
  Observable: status/cost converge without page reload; settled runs stop continuous polling. A closed stream while the stored run is active displays an interrupted-log state with a read-only Reconnect action that remounts that run subscription and replays the existing buffer. Stream failure alone never marks a run failed. Covers: US-3.
- AC-14: WHEN “View trace” is activated for a child in either layout, the system shall open the reused PR drawer for that child's run, including configuration, stats, prompt assembly, raw output copy, and live/persisted log as available.
  Observable: `trace=<run_id>` opens only a retained child of the displayed comparison. A missing trace is labelled unavailable, with read-only Retry; a trace arriving after the terminal status becomes visible on Retry. A missing trace never changes the run outcome. Covers: US-3.
- AC-15: WHEN the user switches Columns or Tabs + detail, the system shall show the same run, originals, actions, and disagreement groups, retaining layout, active agent, and conflict filter in the URL.
  Observable: reload restores those choices; switching launches no review. An invalid view falls back to Columns, an absent/deleted active run falls back to the first retained column, and an unrelated trace ID opens no drawer. Columns are ordered by child start time then run ID, independently of completion order. Covers: US-4.
- AC-16: WHEN a finding is selected in Tabs + detail, the system shall show its severity, location/range, confidence, rationale, suggestion or “No suggested fix”, attribution, and action state.
  Observable: detail values correspond to the selected original finding ID. Covers: US-4, US-6.
- AC-17: WHEN Accept or Dismiss succeeds, the system shall persist the action on that original finding through the existing action route and refresh both result layouts and the PR's view.
  Observable: timestamp/state survives reload; failed mutation is reported without claiming success; grouped siblings are not modified. Covers: US-4.
- AC-18: WHEN Turn into eval case is selected for a decided finding, the system shall reuse the L06 draft/editor/save flow for its original agent and finding.
  Observable: undecided findings have a disabled action with explanation; existing 409 reasons are displayed; closing the draft stores nothing; explicit save creates the case. Covers: US-4, US-6.
- AC-19: WHEN finding actions are displayed, the system shall render Learn as disabled with an explanation that Memory support is future work.
  Observable: Learn sends no mutation or model request. Covers: US-4.
- AC-20: WHEN persisted findings in a multi-run are compared, the system shall group matches using same file, inclusive overlapping line ranges, and similar gist as defined in D-3, while preserving every original finding and its attribution.
  Observable: same-location unrelated titles with no matching bridge remain separate; all grouped member IDs can be opened in detail. A transitive A–B–C bridge follows D-3 even when A and C do not directly match; the UI labels groups as approximate matches, not proven semantic duplicates. Covers: US-5, US-6.
- AC-21: WHEN a comparison group is displayed, the system shall show every retained participant's strongest matched severity, or “did not flag” only for a successfully completed participant without a match, or its running/failed/cancelled state otherwise.
  Observable: incomplete or unavailable outcomes never count as negative findings. Covers: US-3, US-5.
- AC-22: WHEN “Show only conflicts” is enabled, the system shall show groups with at least two comparable completed participants whose severities differ or where one flagged and another did not; disabling it shall show all groups.
  Observable: unanimous groups are hidden only by the filter; unavailable participants alone do not create conflict; a single-agent comparison has no conflicts. Covers: US-5.
- AC-23: WHEN totals are shown, the system shall label actual stored child-duration maximum separately from the pre-run estimate and show total cost only if every retained child has known cost.
  Observable: missing actual cost gives an unknown total; known zero remains $0.00; an empty retained roster has null cost and duration. Duration is described as maximum agent duration, not measured end-to-end wall-clock time. Covers: US-1, US-3.
- AC-24: IF an agent is deleted or an existing delete action removes a child run or review, THEN the system shall show remaining stored results without substituting unrelated reviews or presenting deleted outcomes as “did not flag”.
  Observable: nullable agent attribution has an “Unavailable agent” label; removed children disappear, missing review data is unavailable, and an empty parent shows “Results no longer available”. Covers: US-2, US-5, US-6.
- AC-25: IF a request supplies an ID outside its server-resolved workspace, or a comparison read pairs a parent with another PR, THEN the system shall return a non-disclosing not-found response before returning results or making changes.
  Observable: new comparison and latest-for-PR reads validate the PR even when no parent exists; child/review reads are scoped to workspace, PR and persisted parent membership. Generic trace, finding and eval routes retain their existing workspace boundary, not a new parent parameter. The comparison UI derives action IDs from its retained originals and ignores foreign-to-comparison URL selections. Covers: US-2, US-6.
- AC-26: WHEN configuration or results cannot load, the system shall show an explicit error with a read-only retry; empty PR/agent lists shall show a descriptive empty state and unavailable start action.
  Observable: read retries never submit a launch; an uncertain launch response is not automatically retried. Explain that a launch may have started and offer latest-run navigation, without asserting that the latest run is necessarily this request. Covers: US-1, US-2.

## Edge cases

- EC-1: One or zero selected agents — AC-3, AC-5, AC-22; one is permitted.
- EC-2: Mixed/no history, unknown price, free model, changed model — AC-4, AC-23, D-2.
- EC-3: Duplicate click, duplicate request members, stale disabled/deleted selection — AC-3, AC-6. Separate deliberate requests create separate parents; no cross-tab idempotency promise.
- EC-4: Concurrent multi-runs on one PR — AC-5, AC-9, AC-11; membership never mixes them.
- EC-5: Shared preparation failure, provider failure, cancellation during preparation followed by diff failure, late model response after cancel/reap/delete, restart, interrupted SSE and late/absent trace — AC-8, AC-9, AC-13, AC-14.
- EC-6: No findings or every agent unavailable — AC-21, AC-22, AC-26; show no groups, not “all agents agree”.
- EC-7: Transitive matches, several findings from one agent, unrelated overlapping issues — AC-20, D-3.
- EC-8: Deleted agent, review, child run, or PR — AC-24, AC-25; deleted PR yields not found.
- EC-9: Missing eval eligibility, action failure, cancelling the editor — AC-17, AC-18.
- EC-10: PR closes or merges — accepted: inherit existing review eligibility; add no new PR-state restriction.
- EC-11: HTTP launch response lost after persistence — AC-26; offer latest-run navigation, never silently repeat paid work.

## Non-functional requirements

- NFR-1: Estimate and grouping reads make zero LLM/embedding calls and zero writes. The launch endpoint uses the current review route's 10 requests/minute policy (a per-route limit, not a new global budget). Estimate aggregation is one grouped database read, not one request per checkbox; comparison reads fetch only the selected parent's children/reviews/findings, not all PR history.
- NFR-2: While active, persisted result polling has a 4-second interval; SSE supplies incremental logs. Following a successful poll after completion, the UI displays the terminal state. No promise of a fixed multi-agent speedup.
- NFR-3: Every checkbox, launch control, view toggle, tab, conflict filter and trace action is keyboard reachable and has an accessible label; status is readable without color; dialog close restores focus to its trigger.
- NFR-4: Follow the finished reference's centered Configure layout: maximum width 760px, desktop padding 24px 28px 44px; results/landing maximum width 1200px and desktop horizontal padding 28px. At 375px, controls fit the viewport and columns scroll within their region instead of widening the page.
- NFR-5: No new dependencies, model prompts, or aggregate log protocol. Existing untrusted-input and grounding gates remain in the review execution path.

## Cross-module interactions

1. Client reads enabled agents and review-history estimates, then submits PR plus selected agent IDs to reviews.
2. Reviews validates workspace membership and enabled state, persists the parent and all children atomically, and returns targets. Background execution reuses shared PR preparation and independently runs each selected agent.
3. Existing review execution persists agent runs, reviews, findings and traces; the client reads comparison results and subscribes to existing child event streams. A child failure is data in the comparison, not a failure of sibling results.
4. Accept/Dismiss goes to reviews. Turn into eval case reads the existing eval draft and saves only through the eval module; draft eligibility failure remains an actionable 409. Learn has no backend interaction.
5. B consumes the unchanged attribution chain and the shared comparison additions after A merges. CI ingestion is not called by this feature.

## Provenance

| Input | Source / producer | Freshness and missing/degraded behavior |
|---|---|---|
| Workspace | Existing server request context | Resolved per request; never supplied as authority by the browser. |
| Repo/PR identity, number and labels | Existing repos/pulls APIs and stored PR | Read when choosing; revalidate on launch; missing/inaccessible is 404. |
| Selected agent IDs | User checkboxes | Snapshot of explicit submission; duplicates rejected; stale eligibility rejects whole launch. |
| Agent name, description, enabled state, provider/model | Agents module | Read for configuration; validate before persistence; eligibility and base agent configuration are captured at launch resolution. Disabling an agent afterward affects later launches, not accepted runs; existing per-run skill/context loading remains unchanged. Missing historical agent is labelled unavailable. |
| Estimates | Same-workspace, successful local `agent_runs`, current agent ID/provider/model | Read on configuration load, refetch on reopening; average each known metric independently; no eligible samples means null. |
| Diff, intent and agent configuration | Existing executor, pulls/intent/agents services | Prepared for this launch, diff/intent shared across children; preparation failure follows AC-8, existing degraded intent behavior retained. |
| Skills, context, specs, memory and prompt inputs | Existing review assembly | Existing sources and missing-input behavior unchanged; this feature adds no prompt input. |
| Membership and start time | Persisted multi-run and linked child runs | Immutable launch association; refresh reads same identity; not inferred from chronological proximity. |
| Findings, verdict, score, summary, decision timestamps | Reviews/findings persisted after grounded execution; user action routes | Read only for linked runs; missing review is unavailable; originals remain authoritative. |
| Status, error, duration, tokens and cost | Persisted `agent_runs` | Refreshed during execution; null stays unknown; child status survives SSE loss. |
| Live events / trace configuration, prompt assembly and raw output | Existing run bus / `run_traces` | In-memory replay while active, persisted trace afterward; absent trace is explicit. |
| Group membership and participant takes | Deterministic derivation from those originals and statuses | Recomputed on read; never becomes a replacement original or prompt. |
| Eval draft | Existing eval draft endpoint, original finding and PR diff | Produced only on explicit action; L06 eligibility errors displayed; save stays explicit. |

## Contracts

New JSON uses snake_case. Existing legacy review callers and their response shape remain supported. New endpoints belong to reviews and return shared Zod-validated contracts.

| Route | Request | Response |
|---|---|---|
| `POST /pulls/:id/multi-agent-run` | `MultiAgentRunRequest`: `{ agent_ids: UUID[] }`, nonempty and unique | 202 `MultiAgentRunTriggerResult`: `{ id, pr_id, targets: ReviewRunTarget[] }`; persist before returning. |
| `GET /pulls/:id/multi-agent` | Optional `multi_run_id` UUID query; absent means latest for this PR | 200 `MultiAgentRun`; no run is 404, distinct from the optional latest lookup. |
| `GET /multi-agent/latest` | None | 200 `MultiAgentRunLatest`: `{ id, pr_id, pr_number }` or null. |
| `GET /pulls/:id/multi-agent/latest` | PR UUID | 200 same latest shape or null for an accessible PR without runs; inaccessible PR is 404. |
| `GET /multi-agent/estimates` | None | 200 `{ agents: MultiAgentEstimate[] }`, each `{ agent_id, est_duration_ms: number|null, est_cost_usd: number|null, has_history: boolean }` for current enabled agents. |

The dedicated read-only estimates endpoint is a deliberate departure from the reference's agents-list extension: it keeps review-history aggregation in A's owned reviews module and leaves the agents API untouched. Names/descriptions still come from the existing agents query.

- `MultiAgentRun` retains `id`, `pr_id`, `pr_number`, `ran_at`, `columns`, `conflicts`, `agent_count`, `total_duration_ms`, `total_cost_usd`. `agent_count` counts retained child rows; `total_duration_ms` changes to a nullable integer and is null when the roster is empty or at least one child duration is unknown. `total_cost_usd` follows AC-23.
- `AgentColumn` retains run/provider/model/verdict/score/summary/metrics and gains nullable `error`. Its `status` becomes `RunStatus.nullable()` to preserve unknown stored status as unavailable, not fabricated running/success; only `running` enables active polling. `agent_id` becomes nullable for deleted agents. Its findings reuse the existing `FindingRecord` schema for detail and actions, not a parallel hand-maintained copy of those fields. Add nullable `review_id` to the column to distinguish a successful zero-finding review from a deleted/missing review. Column `run_id` is the stable UI identity.
- `Conflict` represents every group, not only conflicts, retaining `file`, `line`, `title`, `takes`, and adding `finding_ids: string[]` and `is_conflict: boolean`.
- `ConflictTake` retains persona/note, uses nullable `agent_id`, and adds `run_id` plus `finding_ids`. Its verdict is a severity, `ignored` (UI: “did not flag”), `running`, `failed`, `cancelled`, or `unavailable`. Only successful runs with a persisted review can produce severity/ignored takes.
- Attribution contract for B: a finding's `review_id` identifies its original review; `ReviewRecord.agent_id` identifies its producer and `ReviewRecord.run_id` identifies its run. Multi-agent membership is additional and nullable for ordinary/CI runs. Never rewrite raw `Finding` model-output contracts to insert grouping metadata or merge originals.
- Persistence adds nullable `agent_runs.multi_run_id` (TS `multiRunId`), FK to `multi_agent_runs.id` with `ON DELETE SET NULL`, plus a lookup index. One generated migration is expected; historical and CI runs remain ungrouped. The reviews repository owns the parent and children and creates them in one transaction; no model/external call runs inside that transaction or before commit. Do not call a parent insert followed by independently committed child inserts. Derived groups are not persisted. No timestamp backfill and no new parent deletion endpoint. Latest lookups order by `ran_at DESC, id DESC` for deterministic ties.
- Invalid shape/empty/duplicate IDs: 400; disabled selection: 400 `invalid_run_request`; missing/foreign PR, agent, parent or mismatched PR-parent pair: 404; existing rate limit: 429. Reuse the application's error envelope. No model invocation on validation refusal.
- Reuse `GET /runs/:id/events`, `GET /runs/:id/trace`, run history/active routes, finding actions, and L06 draft/save routes unchanged. No new event kinds. Preserve existing mixed-case SSE event fields as a legacy contract.

## Untrusted inputs

- Request IDs and query fields: validate shape and resolve within workspace before use. Parent and child association is server-produced, never accepted from the browser.
- PR titles/body, diffs, repository files, comments and model output: retain existing `wrapUntrusted()` and grounding behavior; no new prompt path, shell evaluation, or executable use of these values.
- Agent labels/descriptions, finding titles/rationale/suggestions/errors and trace output: render with existing safe text/Markdown components, never raw executable HTML. Existing trace/redaction rules remain authoritative; do not add secret-bearing diagnostics.
- Finding filenames and ranges: compare as data, not filesystem paths to open; link through existing encoded navigation. Grouping consumes persisted grounded findings only.

## Decisions and assumptions

- D-1 — Reuse the review pipeline, resolving the selected set in the new multi-agent service and adding genuine concurrency at the existing executor loop using failure-isolated settlement. Both new UI entry points use the parent-run launch endpoint. Keep the legacy single/all request and response contracts unchanged; its executor also becomes concurrent. Do not add a second selected-set option to the legacy endpoint, a second engine, worker queue, or scheduler.
- D-2 — Estimates are arithmetic means of known metrics from successful local runs for the same workspace, agent, provider and model. `has_history` means at least one such successful run, not that both metrics are known. Do not mix CI history or previous models. When any selected metric is missing, show the known subtotal/max explicitly as a partial estimate with the missing-agent count; when none are known, show “No history”. Estimates exclude shared preparation and are not guarantees. Prompt/version changes are not modeled in this simple estimate.
- D-3 — Similar gist uses normalized title tokens: lowercase Unicode letters/numbers, split on other characters, distinct tokens; token-set Jaccard similarity at least 0.5, with nonempty sets. A matching pair also needs identical stored file and inclusive range overlap. Groups are connected components of these matches; transitive membership is intentional. For each agent use highest severity for the compact take, but expose every original member. Sort by file, first line, then stable finding ID; severity ties use finding ID. This is an approximation, not semantic equivalence; unlike the reference it does not group every unrelated overlap. No paid classifier or dependency. Matching is presentation-only and cannot suppress originals or drive actions. Representative title is highest severity, then smallest finding ID; run IDs identify takes even after agent deletion. Empty-token titles remain standalone; input permutations must produce identical groups and order.
- D-4 — Successful agents with no match are negative takes; running, failed, cancelled and missing reviews are unavailable for agreement. Per-agent score or overall review verdict is not a finding severity.
- D-5 — Latest-run landing and explicit new-run mode follow the finished reference. Canonical results URL: `/multi-agent-review/<pr_id>?multi_run_id=<id>`; `?new=1` on the landing opens configuration. URL keys for results are `view=columns|tabs`, `agent=<run_id>`, `conflicts=1`, `trace=<run_id>`. Default is Columns with all groups.
- D-6 — Keep successful originals and nullable attribution rather than snapshotting all editable agent metadata. Historical labels may reflect a renamed agent; deleted agents are unavailable. Existing explicit deletions remain destructive; retained-child counts describe what remains, not an immutable audit roster.
- D-7 — The fork's working L06 flow takes precedence over reference placeholders. Learn alone is disabled. No new eval backend or automatic case trial is part of this feature.

## Ownership, shared files, and merge order

The following is the assignment's ownership boundary, not an implementation task list.

| Owner | Paths / contract responsibility |
|---|---|
| A exclusively | `specs/2026-12-20-multi-agent-review.md`, later `docs/plans/multi-agent-review.md`; `client/src/app/multi-agent-review/**`; PR picker and minimal PR integration under `client/src/app/repos/[repoId]/pulls/[number]/**`; `client/src/lib/hooks/multiAgentReview.ts`; `client/src/lib/utils/multiAgentEstimate.ts`; feature message files. |
| A exclusively | `server/src/modules/reviews/multi-agent-*.ts`, minimal changes to existing reviews routes/service/executor/repository and `repository/multi-agent.repo.ts`; unavoidable parent-link addition in `server/src/db/schema/runs.ts` and its newly generated migration. |
| A first, B additive after merge | `server/src/vendor/shared/contracts/observability.ts` and client mirror for contracts above; `review-api.ts` only if an additive attribution clarification proves necessary. A preserves existing attribution for B. Both mirrors must be identical. |
| Shared, coordinated | `client/src/vendor/ui/nav.ts`, minimal `client/src/components/app-shell/**` navigation wiring, shared navigation messages, and `server/src/modules/index.ts` only if registration needs it. A adds only Multi-Agent Review; B later adds CI navigation. |
| Bounded reuse surface resolved in debate | `client/src/components/run-trace/**`: move the existing drawer subtree and existing tests together; `client/src/components/eval-case/**`: move only EvalCaseButton/dialog alongside the already shared CaseEditorModal. Update minimal PR imports, with no cross-route private imports or generic component framework. No shared message-loader edit: `client/src/i18n/request.ts:15` already discovers namespace files. |
| Shared, A first | `client/src/lib/hooks/reviews.ts`: narrowly integrate comparison cache invalidation for existing finding/delete mutations; `client/src/lib/hooks/trace.ts` only for exposing read-only trace retry if needed. Keep query keys in their domain hooks and avoid a runtime import cycle. B reuses the resulting hooks, without unrelated rewrites. |
| B exclusively / forbidden to A | `server/src/modules/ci/**`, `agent-runner/**`, `client/src/app/ci/**`, CI tab of the agent editor, `.github/**`; CI manifest/ingest additions in `eval-ci.ts` remain B's responsibility. |

Merge A first. B updates to A's merged base, consumes attribution/contracts without redefinition, and applies additive CI navigation changes. The coordinator then checks navigation and end-to-end interoperability. Each build report names every shared file actually touched. This debate stage writes only this spec and performs no git writes. The bounded shared surfaces above are decisions for the build stage, not files changed here.

## Verification commands and acceptance evidence

Debate-stage checks: verify all sections, unique AC IDs, story coverage, edge-case links, source grounding, resolved option comparisons, and that only this spec changed from stage entry. No application checks are needed for a spec-only addition; no skill, agent definition, prompt or instruction file changes are requested.

For the later build, run inside each package:

| Package | Commands |
|---|---|
| server | `pnpm typecheck`; `pnpm lint`; `pnpm exec vitest run --exclude '**/*.it.test.ts'`; `pnpm lint:arch` when imports change. |
| client | `pnpm typecheck`; `pnpm lint`; `pnpm test`. |
| mirrored shared contracts | Both package typechecks above and byte-for-byte comparison of changed mirror files. |
| schema addition | `pnpm db:generate` once, creating only a new migration; do not apply it or edit existing migrations. |

Keep existing tests green and update covered behavior; per the common brief, new test files are limited to small pure-helper unit tests. The coordinator owns isolated integration tests (`cd server && pnpm exec vitest run .it.test`), e2e and visual acceptance afterward, with private resources and no shared development database. The build session must report those as not run, not passed.

Acceptance evidence must cover selected-set launch and overlapping execution, atomic failure, same-PR concurrent membership, reload/restart, cross-workspace rejection, grouping gist/range boundaries, incomplete participants, unknown/zero cost, actions on original IDs, and original PR trace/eval reuse. Use controlled providers for failure/concurrency evidence. The later authorized demo records one-agent versus three-agent runs on the same demo PR, actual cost/tokens/wall-clock time and limitations; do not claim a 3× speedup from estimates. No paid measurements or browser activity occur in this stage.

## Debate and decisions

**Problem:** The reference interactions must work on this fork without losing original findings, comparison identity, or the fork's existing trace and eval behavior. The lab's assumed executor and grouping capabilities are only partially present here.

**Done when:** The planner has one bounded design, observable acceptance criteria, explicit shared-file ownership and a verification handoff. This debate resolves design choices only; it does not certify any runtime invariant.

The requested debate-stage edit overrides the brainstorm agent's usual read-only report format. No plan or implementation is produced. Cost triples below are **build / rollback / maintenance**: L = low, M = medium, H = high, relative to this feature. Each row includes a defer/leave-as-is option.

| Point | Options and costs | Chosen decision and reason | Evidence in this fork |
|---|---|---|---|
| BD-1: Selected-set entry point | **Dedicated parent launch** M/L/L: add one route/service, isolated client rollback, shared executor. **Extend legacy route with parent semantics** M/M/M: conditional response and automatic callers to maintain. **Defer picker** L/L/L: misses the assignment. | Dedicated `/pulls/:id/multi-agent-run`, preserving legacy request/response. Reuse target lookup, repository and executor rather than introducing another review engine. Successful launch navigates to its returned identity, not a latest lookup. | `server/src/modules/reviews/routes.ts:27`, `service.ts:45`, `service.ts:130`; reference spec makes the same dedicated-route choice. |
| BD-2: Real parallel work | **Concurrent settlement in existing loop** M/L/L: preserves shared preparation and per-run handling. **New queue/worker pool** H/H/H: scheduling and recovery protocol. **Keep sequential** L/L/L: contradicts live parallel lanes and the duration label. | Concurrent settlement in the existing executor; every job handles its own failure. Preserve shared diff/intent and cancellation checkpoints. No configurable scheduler. Provider throttling remains a per-child failure; no promised speedup or new global resource quota. | `server/src/modules/reviews/run-executor.ts:134`, `:179`, `:322`, `:351`. |
| BD-3: Durable membership and atomicity | **Nullable child FK + one repository transaction** M/M/L: one migration; old callers omit the link. **Separate membership table/immutable roster** H/H/M: extra joins and retention rules. **Infer by timestamps/no schema change** L/L/H: mixes concurrent runs and cannot satisfy reload identity. | Child `multi_run_id`, indexed and nullable. Reviews owns both parent and children; one transaction commits all or none before execution. Use `container.reviewRepo`, not the reference's `new ReviewRepository(container.db)`. SQL belongs in `repository/multi-agent.repo.ts` behind the existing facade; route handlers stay in `routes.ts`. | `server/src/db/schema/runs.ts:8`, `:57`; `server/src/modules/reviews/repository/run.repo.ts:171`; `server/.dependency-cruiser.cjs:10`; `server/AGENTS.md:85`. |
| BD-4: Estimates and cost honesty | **Dedicated grouped read + client sum/max** M/L/L: confined to A; no per-checkbox request. **Extend agents-list contract** M/M/M: broader ownership and coupling. **Defer estimates** L/L/L: misses required pre-run cost. | Keep D-2 and the dedicated endpoint. Means use known metrics independently for matching workspace/agent/provider/model and `source=local,status=done`. Null is unknown, zero is free; partial estimates explicitly name missing participants. All-history means are acceptable for this small local app; no training, moving-window configuration or version snapshot. | `server/src/db/schema/runs.ts:24`, `:31`; `server/INSIGHTS.md:44`; estimate endpoint is a deliberate reference deviation. |
| BD-5: Match predicate | **File/range + title-token threshold** M/L/L: small deterministic helper with imperfect recall. **Location only** L/L/L: merges unrelated issues at the same lines. **Defer / model-based semantic grouping later** L/L/L now (H/H/H for model service): fails the lab now and adds paid work later. | Keep D-3's Jaccard >= 0.5 approximation, no stopword tuning or embeddings. Explain approximate grouping; expose all originals. The reference has only a range matcher, so do not claim that its helper already meets the lab's gist condition. | Reference `server/src/modules/reviews/multi-agent-conflicts.ts:38`; no matching helper found in the fork's reviews module, reviewer-core or client logic; `server/src/vendor/shared/contracts/findings.ts:55`. |
| BD-6: Transitivity and disagreements | **Connected components + completed-review takes** M/L/L: preserves reference grouping, with documented bridges. **All-pairs-compatible clusters** M/L/M: avoids bridges but changes reference semantics and needs an arbitrary cluster policy. **Leave reference takes unchanged** L/L/L: would call failed/running participants “did not flag”. | Keep connected components, explicitly accept bridges, label approximate matches, and key every take by run ID. A negative take requires `done` plus a retained review; nullable/deleted attribution is still distinct by run. Conflict considers only comparable takes, never run failures or overall review verdict. | `server/src/vendor/shared/contracts/observability.ts:28`, `:63`; reference matcher builds takes without statuses; `server/src/modules/reviews/repository/run.repo.ts:81`. |
| BD-7: Live logs and trace timing | **Reuse streams + independent polling + explicit read retries** M/L/L: small UI recovery controls. **Rewrite SSE with automatic reconnect/multiplexing** H/M/H: new shared lifecycle and replay policy. **Use existing hook without recovery** L/L/L: can silently stop logs and cache a temporary missing trace. | Keep 4-second outcome polling while active. Reconnect remounts only that child's existing stream; replay replaces that subscription's log rather than appending duplicate lines. Keep stream interruption separate from stored status. Trace Retry refetches the same run after transient absence. No aggregate SSE or endless trace polling. | `client/src/lib/hooks/reviews.ts:252`, `:285`; `client/src/lib/hooks/trace.ts:12`, `:22`; `server/src/modules/reviews/run-executor.ts:369`, `:425`. |
| BD-8: Reuse and ownership | **Move drawer and eval action to shared components** M/L/L: structural move with existing tests/imports. **Copy them into the new route** M/L/H: fixes diverge. **Defer reuse/import route-private code** L/L/M: violates feature requirements or client dependency rules. | Resolve the bounded ownership extension listed above. Reuse the already-shared CaseEditorModal, moving only its route-private action/dialog. Preserve PR behavior and namespace text. No new message-loader registration or shared UI-kit rewrite. | `client/AGENTS.md:54`; PR `RunTraceDrawer/hooks/useDrawerRun.ts:35`; PR `FindingCard/EvalCaseButton.tsx:14`; `client/src/i18n/request.ts:15`. |
| BD-9: Actions and cache convergence | **Existing action hooks + narrow invalidation** M/L/L: one original action flow for both screens. **New multi-agent action backend** H/M/H: duplicated eligibility and permissions. **Defer actions / reference placeholders** L/L/L: wrong for this fork's working L06. | Accept/Dismiss targets one original. Invalidate affected comparison keys and PR views after success, including deletion paths; navigation back to a settled comparison must not retain removed results. L06 uses the same finding draft and shared editor, with explicit save; Learn stays disabled. No server eval-module changes. | `client/src/lib/hooks/reviews.ts:195`, `:220`; `server/src/modules/eval/service.ts:216`; PR `FindingCard/EvalCaseButton.tsx:73`. |
| BD-10: Latest navigation and result state | **Latest landing + canonical parent URL + URL view state** M/L/L: follows reference and client conventions. **New history browser/store** H/M/M: more product scope. **Always configure / derive latest on each detail read** L/L/L: loses revisit identity. | Keep D-5. Latest lookups are scoped and deterministically ordered; an explicit parent URL never silently falls back to latest. Deleted tab/trace targets are ignored. Configuration cancel returns to the previous comparison when present; first-run cancel leaves an empty landing with Start new review. | `client/AGENTS.md:56`; `server/src/db/schema/runs.ts:57`; reference MultiAgentLanding and the latest service methods. |
| BD-11: Identity and authority | **Server workspace checks + comparison membership reads + member-derived UI IDs** M/L/L: follows current trust model. **Require parent IDs on every legacy trace/action API** H/H/H: changes unrelated callers. **Assume UUID secrecy / defer guards** L/L/L: no workspace boundary. | Refine AC-25: generic routes remain workspace-scoped; comparison routes additionally bind PR and parent. The server owns associations, request context owns workspace, DB owns results. Reject partial valid/foreign selections before writes. Agent enablement is checked at launch resolution; disabling afterward is not retroactive revocation. No authentication redesign. | `server/src/modules/_shared/context.ts:9`; `server/src/modules/reviews/service.ts:106`; `server/src/modules/reviews/findings.ts:18`; `server/src/modules/eval/service.ts:216`. |
| BD-12: Retention and terminal states | **Current destructive deletion + explicit unavailable states** M/L/L: retained results only. **Tombstones/full audit snapshots** H/H/H: migration and retention product. **Defer deletion/race semantics** L/L/H: false negative takes or overwritten cancellations. | Keep D-6; this is a comparison, not an immutable audit ledger. Retain distinct nullable-agent runs; no phantom “did not flag” for removed reviews. Preserve terminal outcomes under late completion/preparation failure. Empty roster totals are null. Store no new overall parent status that could diverge from children. | `server/src/db/schema/runs.ts:13`; `server/src/modules/reviews/repository/run.repo.ts:81`, `:147`, `:213`; `server/test/atomic-writes.it.test.ts:390`. |
| BD-13: Acceptance without expanding the test workflow | **Pure-helper tests + update existing seam tests + coordinator runtime checks** M/L/L: meets the common brief. **Large new integration/e2e suite in this stage** H/M/H: exceeds stage and test ownership. **Only compile existing code** L/L/L: cannot prove atomicity, overlap or final UI attribution. | No code/tests now. During build, extend existing relevant tests rather than new non-helper files; coordinator executes isolated integration/e2e afterward. Failure evidence and unresolved matrix rows remain visible. No paid calls just to prove concurrency; controlled delayed providers suffice. | `TESTING.md:8`; `server/test/atomic-writes.it.test.ts:55`; common brief stages and check exclusions. |

### Consolidated integrity acceptance record (open)

**MAR-I1 — comparison identity and outcome integrity. Owner:** worktree A executor; coordinator owns isolated runtime acceptance and the later independent acceptance pass on a frozen build snapshot. This groups launch, lifecycle, grouping and action-identity violations into one bounded package, not separate repair loops. **Verdict: UNVERIFIED.** No runtime defect is claimed closed by this document.

**Invariant:** An accepted selection creates exactly one parent and one distinct child per selected agent, or creates nothing. Every child, review, finding, take and action shown for that parent derives from the same workspace and PR and its persisted membership. Only a completed child with a retained review can supply an affirmative or negative finding verdict. Terminal cancellation/restart/deletion cannot be undone by later work. Originals and known/unknown accounting remain authoritative through reload, replay, both layouts and L06 draft/save.

**Threat boundary:** The browser can alter IDs, duplicate/reorder submissions and URL state; model output and repository text are untrusted data. Providers can fail or finish late; network delivery, process interruption and authorized deletion can remove intermediate evidence. Server-resolved request context, the existing validation/grounding path and the workspace-scoped database are trusted. The local no-auth provider is not a new multi-user authentication guarantee. Direct database tampering, distributed execution, historical forensic retention and B's CI ingest are outside this feature. Agent disablement applies to future launch resolution, not accepted work; no additional expiry or revocation protocol is introduced.

**Path to final consumers:** checkbox selection -> request validation and workspace/PR/agent resolution -> atomic parent/child persistence -> existing executor and grounded original outcomes -> scoped comparison read -> SSE replay plus persisted reconciliation -> Columns/Tabs/detail -> original finding action or L06 draft/editor/save. B receives unchanged attribution contracts after A merges; its authenticated ingest remains B's acceptance responsibility.

| Matrix family | Required sibling scenarios and acceptance evidence | AC / evidence destination |
|---|---|---|
| Entry points / actors | Both pickers; empty/duplicate/malformed IDs; mixed valid and foreign agents; disabled/missing selection; foreign PR; accessible PR with no parents. No partial records or paid work on refusal. Retry reads after a lost launch response, without automatically resubmitting. | AC-3, 5, 6, 25, 26; existing `server/test/reviews.it.test.ts`, coordinator API acceptance. |
| Transaction / read-back | Fail a later child insert, then read back both tables; concurrent deliberate launches on the same PR stay disjoint; response target order and persisted IDs agree; explicit old parent never follows latest; wrong PR-parent pair returns 404. | AC-5, 9, 11, 25; extend `server/test/atomic-writes.it.test.ts` and reviews integration coverage. |
| Lifecycle / recovery | Overlapping delayed providers; shared diff failure; one provider fails; cancel during shared preparation then fail preparation; cancel/reap/delete before late completion; reload and restart after parent commit. No cancelled child becomes failed merely because shared preparation failed; no late success creates its review; siblings settle independently. | AC-7–9; existing atomic-writes and `server/test/reviews-superseded-run.it.test.ts`; coordinator restart/read-back checks. |
| Persistence / deletion | Deleted agent with retained result; two deleted agents stay distinct by run ID; deleted review vs successful empty review; one/all children deleted; PR deleted; null stored status is unavailable, never successful. Empty parent shows no totals or invented consensus. | AC-21, 23–25; comparison response and both layouts. |
| Derived matching | Same file and inclusive ranges touching at line 12 match; ranges ending at 12 and starting at 13 do not. Token sets `{alpha,beta,gamma}` / `{alpha,beta,delta}` match at 0.5; `{alpha,beta}` / `{beta,gamma}` do not. Empty tokens, different files, duplicate tokens, case/punctuation and permutations. A–B–C bridge is intentionally connected; every original survives. | AC-20; new small pure grouping-helper tests allowed by the brief. |
| Participant verdicts | Done + retained review + no finding => did not flag. Running/failed/cancelled/missing review => unavailable state. Multiple findings from one participant use highest severity; fewer than two comparable participants => no conflict. Deleted agent retains its result attribution through run ID. | AC-21, 22; grouping-helper tests and coordinator rendered results. |
| Accounting | Known zero vs null, one/all unknown, no samples, changed model/provider, foreign workspace and CI history excluded, empty retained roster. Estimate max/sum differs explicitly from actual child max and measured end-to-end time. | AC-4, 23; estimate-helper tests and grouped-read integration evidence. |
| Streams / final consumers | Disconnect one stream while siblings continue; polling reaches terminal outcome; reconnect replays without duplicate display; status arrives before trace; Retry obtains late trace; missing trace after restart remains explicit. Reload/filter/tab changes and foreign trace URL never swap the selected parent's originals. | AC-12–16, 25; existing drawer tests moved with component, coordinator UI checks. |
| Actions / sibling bypass | Accept one of several grouped originals, then read both layouts and PR: only its timestamp changes. Repeat through the other layout; foreign-workspace finding and eval draft rejected; same-workspace unrelated URL ID ignored by comparison UI. Missing-agent/undecided/out-of-diff L06 draft yields existing refusal; cancel saves nothing; explicit save uses original agent. | AC-17–19, 25; existing action and eval tests plus coordinator draft/save UI evidence. |

The implementer must preserve one consolidated MAR-I1 record with actual test/command evidence on the finished commit plus any uncommitted snapshot. Before acceptance, perform an adversarial bypass pass through the alternate picker, same-PR concurrent parent, deleted review and delayed completion—not merely the original happy path. Pure grouping/estimate input permutations supply property-style evidence without a dependency. The independent pass evaluates this matrix once after the bounded package and relevant checks; repeat only unresolved criteria or changed code. Missing isolation, unexecuted runtime checks or unresolved terminal-state behavior keep MAR-I1 **UNVERIFIED**, regardless of compile/unit results.

### Design acceptance traceability

| AC IDs | Decision coverage | Status in this debate |
|---|---|---|
| AC-1–6 | BD-1, BD-3, BD-4, BD-10, BD-11 | Decisions resolved; implementation unverified. |
| AC-7–9 | BD-2, BD-3, BD-12, MAR-I1 lifecycle rows | Decisions resolved; concurrency/recovery proof pending. |
| AC-10–16 | BD-7, BD-8, BD-10 | Decisions resolved; UI/reuse proof pending. |
| AC-17–19 | BD-8, BD-9, BD-11 | Existing flows verified by source inspection; new consumers unverified. |
| AC-20–24 | BD-4, BD-5, BD-6, BD-12 | Deterministic semantics resolved; runtime results unverified. |
| AC-25–26 | BD-1, BD-7, BD-11, MAR-I1 identity rows | Boundary clarified; runtime refusal/recovery proof pending. |

## Open questions

None requiring user clarification. D-1–D-7 and the decisions below are resolved for planning under the common brief. Runtime acceptance and the integrity record remain unverified; a resolved specification is not evidence of working code.
