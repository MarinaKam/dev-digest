# Spec: Agent Performance
Spec ID: SPEC-2026-12-22-agent-performance
Status: approved
Supersedes: none

## Problem and user
Review owners need a workspace-wide comparison of agent activity, cost and acted-on findings, with a drill-down that reports identical metrics for the same period.
The optional course homework requests a Global dashboard, period controls, four KPIs, an agent table, two cost breakdowns and a comparison against agent Stats.
Grounding snapshot: `724a6c0f08fc18fc95b9db57b21179ec853f5607`, clean `feat/agent-performance` before authoring.
Existing scaffolding: `server/src/vendor/shared/contracts/productionize.ts:139` (`AgentPerfRow`, `AgentPerf`), `server/src/vendor/shared/contracts/observability.ts:111` (`AgentStats`), `client/messages/en/agentPerformance.json:1`, and nav-key recognition at `client/src/components/app-shell/AppShell/helpers.ts:66`.
Stats is not implemented: `client/src/app/agents/[id]/_components/constants.ts:12` omits it; `AgentEditor/AgentEditor.tsx:18` falls back to Config; `server/src/modules/agents/routes.ts:78` has CRUD/context/model routes but no statistics endpoint. Searches of all server modules and client routes/hooks found no alternate implementation.
The sidebar has no Global group yet (`client/src/vendor/ui/nav.ts:21`). A reusable trace drawer already exists (`client/src/components/run-trace/RunTraceDrawer/RunTraceDrawer.tsx:18`).

## Goals / Non-goals
Goals: implement the global dashboard and the missing minimal agent Stats tab using one aggregation definition; make sample size, period coverage, missing data and cost provenance visible.
Non-goals: skill Stats, memory, skill-usage panels, CI synchronization, model/review execution, billing reconciliation, historical backfill, new dependencies, schema migration, forecasts or additional time-series analytics.
The course's Sync CI button, skill screens, weekly/hourly severity charts and comparison deltas are reference context, not requirements for this smaller feature. Severity/category totals and the existing recent-run trend suffice.

## Decisions and defaults
The build brief approves this spec and its implementation plan; the owner reviews the result in the pull request.
All six clarification categories are resolved here: scope (Goals), domain (metric rules), interaction (ACs), quality (NFRs), integration (Contracts), failure handling (Edge cases); no unanswered requirement blocks planning.
- Decision (2026-12-22, owner-approved review clarification): the course restriction applies to the performance feature, not the shared shell. Its own requests are GET only and start no review, model call, CI sync or billing request. The existing AppShell PR badge may refresh the PR list from GitHub on any screen, as before this change; this inherited behavior is unchanged.
- Default range: 30 UTC calendar days, including today, from midnight 29 days ago to captured now. “1 day” means today's UTC midnight to captured now, matching the video’s calendar-day presentation; label UTC explicitly.
- Custom dates include both selected UTC dates, encoded as `[start midnight, midnight after end)`; when the end date is today, clamp the upper bound to captured now. Require real dates, start ≤ end, no future date, and ≤366 calendar days. This bounds requests without timezone/DST ambiguity.
- Encode resolved `from`/`to` instants in the URL, retain them across dashboard → Stats → back and agent switching. Reload preserves that exact period; selecting a preset again captures a new end instant.
- Total runs counts every stored run status; cost and duration average only eligible completed runs. This preserves the existing completed-run cost rule (`server/specs/001-run-cost-badge.md`, rules 2–5).
- “Avg accept rate” is the pooled decision ratio, not the mean of per-agent percentages; mark 1–19 decisions “Small sample”, and 0 decisions “No decisions”. Allow sorting with these markers (the homework's permitted alternative).
- Include disabled agents and a separate non-navigable “Deleted / unknown agent” bucket for orphan runs, so deletion cannot silently remove spend. Exclude this combined bucket from most-active-agent ranking because it may represent several agents.
- No persisted cost-origin discriminator exists (`server/src/db/schema/runs.ts:24`); OpenRouter can fall back to an estimate (`reviewer-core/src/llm/openrouter.ts:208`). Label all totals “Recorded run cost · may include DevDigest estimates · billing not reconciled”; never infer billed/reconciled status from provider name.
- Imported CI results are already in `agent_runs` with source `ci`, but no model, tokens, detailed findings or trace are inserted (`server/src/modules/reviews/repository/ci.repo.ts:17`, `server/src/modules/ci/ingest.ts:37`). Include their available metrics; expose missing details, never synthesize them from current agent configuration.

## User stories
- US-1: As a review owner, I want a period-scoped comparison and honest denominators so I can compare activity, cost and acceptance.
- US-2: As a review owner, I want matching agent Stats and stored run traces so I can inspect the evidence without triggering another review.

## Metric rules
- Population R: distinct `agent_runs.id` in the caller's workspace with `from ≤ ran_at < to`, all statuses and both local/CI sources; never union legacy `ci_runs`, eval runs, brief costs or multi-run parent rows. A retry with a new run ID is a distinct run.
- Rows cover every current workspace agent, even with zero runs, plus one orphan bucket if needed (null or unresolvable workspace-scoped agent identity). Agent metadata is current; provider/model cost attribution uses the run's stored values. Missing values use an explicit Unknown bucket.
- `runs = |R|`; last run is maximum `ran_at` within R. Most active is the existing agent with greatest positive run count, tie-broken by ascending agent UUID; no eligible agent → null. Show its name and counted runs.
- Eligible costs C: R with `status=done` and finite nonnegative `cost_usd`, including zero. Total is sum(C), or null if C is empty; average cost is sum(C)/|C|. Missing-cost count is |R|−|C|, explicitly “runs without counted cost”, including non-completed runs.
- Eligible durations D: R with `status=done` and nonnegative recorded `duration_ms`. Average is sum(D)/|D| or null; show |D| as duration coverage. Do not divide either average by all runs.
- Every eligible cost appears once in an agent segment and once in a `(provider, model)` segment, including unknown identities. Sum unrounded values; reconcile within floating-point tolerance `1e-9 × max(1, abs(total))`. Display rounding may differ; label it. Empty C yields empty segments and unavailable cost, not a zero-cost chart.
- Detailed findings F: distinct finding IDs joined through workspace-scoped `kind=review` reviews to completed local runs in R; require matching review/run agent identity (including both null). Never attribute old unlinked reviews by time or PR proximity. Include all finding kinds and all linked historical reviews, not just the latest review per PR.
- Acceptance uses current finding state at read time: accepted timestamp only → accepted; dismissed timestamp only → dismissed; neither → pending; both → invalid decision, excluded from denominator and reported separately. A later decision on a run in R is included; this is not a historical decision-event report.
- Per-agent and pooled rate = accepted/(accepted+dismissed), null when denominator is zero. Expose accepted, dismissed, pending and invalid counts; display `accepted / decisions` and local detailed-finding count. CI aggregate finding counts never become decisions.
- Severity/category totals count F including dismissed/pending findings. Preserve the three severity and five category labels at zero; unknown legacy values go to an explicit Other bucket. `findings_total=|F|`; explain that CI detail is unavailable. `avg_findings_per_run` uses completed local runs only, null if none; `dismiss_rate` uses the same decisions denominator.
- Existing `trend` means the latest ≤20 completed runs in R with recorded findings_count, ordered oldest first with ID tie-break; label its count/coverage. It is not a new time-bucket analysis.

## Acceptance criteria (EARS)
- AC-1: WHEN the user opens Global → Agent Performance, the system shall show `/agent-performance` in AppShell, the four KPIs, required table and By agent / By model cost breakdowns. Covers: US-1.
  Observable: navigation is available without selecting a repository; table columns are Agent, Runs, Avg cost, Avg duration, Accept rate, Last run, View.
- AC-2: WHEN a preset or valid custom period is applied, the system shall use the same resolved period for every metric and drill-down; IF input is invalid, THEN it shall show validation and issue no statistics request. Covers: US-1, US-2.
  Observable: UTC label, URL, request boundaries, reload/back navigation and retained range agree; cancelling custom selection leaves the applied range unchanged.
- AC-3: WHEN stored runs are aggregated, the system shall count population R once, retain zero-run agents and orphan spend, and select most active by period run count. Covers: US-1.
  Observable: mixed statuses/sources, duplicate joins, disabled/deleted agents and deterministic ties produce the defined run counts and last-run values.
- AC-4: WHEN cost and duration are shown, the system shall apply C/D eligibility and coverage, distinguish null from zero, reconcile both cost breakdowns and display the unreconciled-cost disclaimer. Covers: US-1.
  Observable: unknown-only costs show “—”; a free model shows $0.00; tiny positive costs retain precision; averages and totals match the metric rules, without a “billed” badge.
- AC-5: WHEN acceptance is shown globally or per agent, the system shall use the pooled/current-state rules, show numerator/denominator and local-finding coverage, and mark small or absent samples. Covers: US-1, US-2.
  Observable: 0, 1, 19 and 20 decisions have distinct correct labels; pending/invalid/CI-only findings cannot inflate or dilute the denominator.
- AC-6: WHEN the user sorts or expands a row, the system shall retain the selected period, use deterministic ordering and disclose samples; WHEN View is selected, it shall open that agent's Stats with the same period. Covers: US-1, US-2.
  Observable: default runs descending; sorting supports each metric/name column, nulls last in either direction, UUID tie-break; expansion shows only the contract's bounded trend; orphan View is disabled with a reason.
- AC-7: WHEN Stats is opened, the system shall show Runs, Avg cost/run, Avg duration, Accept rate, severity/category totals and period run history using the same aggregate rules as the global row. Covers: US-2.
  Observable: for unchanged stored data and identical bounds, shared API metric fields and rendered values agree; switching agents preserves bounds and never flashes the previous agent's metrics.
- AC-8: WHEN the user inspects run history, the system shall show stored timestamp, PR identity when available, tokens, eligible cost, findings count and source; WHEN View trace is available, it shall open the existing drawer and allow closing it. Covers: US-2.
  Observable: newest-first history pages contain at most 50 rows with stable ID ties; total period run count is separate from page size. CI/missing traces and deleted PR links show unavailable states; failure of history/trace does not erase successful metric data.
- AC-9: WHILE data is loading or has failed, the system shall show loading/error states instead of invented metric zeros; WHEN no runs exist, it shall distinguish workspace/period emptiness from a zero-run agent in a populated dashboard. Covers: US-1, US-2.
  Observable: retry, no agents, agents with no runs, one zero-run row, no decisions, no cost and unavailable details are separately testable; failed refetch is visibly stale/error, never fresh-looking previous-period data.
- AC-10: WHEN opening, reloading, retrying, sorting, changing range, expanding or viewing traces, the feature's own requests shall be GET only, read stored data, and start no review, model call, CI sync or billing request. Covers: US-1, US-2.
  Observable: feature requests are GET only and call no review/run endpoint; feature endpoints use no external adapters or writes. Statistics panels add no Sync CI or Run action. The existing AppShell PR badge may refresh the PR list from GitHub on any screen, as before this change. Existing editor controls remain outside this read-only workflow.
- AC-11: WHEN any statistics/history request resolves data, the system shall scope every contributing entity to the caller's workspace; IF an agent is missing or foreign, THEN the per-agent endpoints shall return 404. Covers: US-1, US-2.
  Observable: foreign agent/run/review/PR/CI-metadata IDs disclose neither totals nor names/links; malformed IDs/ranges return 400.
- AC-12: WHEN a response is assembled or a filter changes during a request, the system shall keep its metrics internally consistent and prevent outdated responses from replacing the current selection. Covers: US-1, US-2.
  Observable: simultaneous completion/decision updates cannot split one response's snapshot; changing range/agent mid-flight leaves the matching result visible. Separate requests reflect their own stored-data snapshots.

## Edge cases
EC-1: boundary timestamps, leap day, timezone changes, invalid/reversed/>366-day ranges → AC-2.
EC-2: retries, multi-agent children, zero/disabled/deleted agents, duplicate names, changed model, missing model → AC-3/4/6.
EC-3: null/zero/tiny costs, non-done cost residue, missing/negative duration, partial coverage → AC-4.
EC-4: duplicate finding joins, both decision timestamps, unlinked reviews, later/reversed decisions, CI-only period → AC-5/7.
EC-5: disappeared PR/trace, more than 50 runs, history failure, stale responses, concurrent writes → AC-8/9/12.
EC-6: guessed foreign IDs and inconsistent cross-workspace links → AC-11; no new trust or ingestion path is introduced.

## Non-functional requirements
NFR-1 (AC-10): the feature's own requests are GET only and start no review, model call, CI sync or billing request; its stored-data endpoints perform no writes or external adapter calls. The existing AppShell PR badge may refresh the PR list from GitHub on any screen, as before this change.
NFR-2 (AC-8): at most 50 history rows per request; aggregate results cover the full period, never only the first history page. Database statement count is independent of agent/run count (no N+1).
NFR-3 (AC-1/2/6/8/9): all controls are keyboard-operable with accessible names; sort uses `aria-sort`, expansion uses `aria-expanded`, errors are announced, and charts have textual values so color is not the only signal.

## Cross-module interactions
The client requests performance, Stats and history from the Fastify API; the server reads persisted agents/runs/reviews/findings and optional PR/CI identity metadata. Both aggregates share one service definition. Trace inspection reuses the existing stored-trace endpoint. Validation errors are 400, absent/foreign agents 404, storage failure the existing sanitized 5xx envelope; UI shows retry without fabricated data. No external service participates in the performance endpoints; the inherited AppShell PR badge refresh remains as documented in AC-10.

## Provenance
| Input | Source / producer | Freshness and missing/degraded behavior |
|---|---|---|
| Period, sort, selected agent/trace | User URL/control state | Validate at request boundary; reject invalid periods, default unknown sort to runs descending |
| Agent ID/name/enabled | `agents`, agent editor | Current snapshot; keep disabled, orphan bucket for deleted identity |
| Run ID/time/status/source/cost/duration/model/provider/tokens/count | `agent_runs`, review executor or CI import | Stored read snapshot; preserve nulls; costs are not reconciled billing |
| Finding IDs/severity/category/decisions | `reviews` + `findings`, completed local review and user actions | Current state for linked runs; unknown enum → Other, invalid decisions separately counted |
| PR/repo identity and CI job identity | Workspace-scoped `pull_requests`/`repos` and `ci_run_metadata` | Missing links unavailable; never substitute another workspace's metadata |
| Trace content | `run_traces`, review executor via existing GET trace API | May arrive after completion or be absent; show unavailable/retry, never regenerate |

## Contracts
New GET routes: `/agents/performance`, `/agents/:id/stats`, `/agents/:id/performance-runs`; existing `/runs/:id/trace` remains unchanged.
All new routes require `from` and `to` (RFC3339 instants normalized to UTC, `from < to`, span ≤366 days, no future start; tolerate `to` up to 5 minutes ahead of the server clock and clamp it to server now); history also accepts `page` (integer ≥1, default 1), fixed page size 50. API enforces bounds independently of the UI.
Explicitly extend `AgentPerf`, `AgentPerfRow`, `AgentStats`: period `{from,to,timezone:'UTC'}`, coverage `{cost_runs,missing_cost_runs,duration_runs,local_runs,ci_runs}`, `cost_basis:'recorded_unreconciled'`, `decisions`, `invalid_decisions`, and category/Other counts where relevant. Summary additionally has accepted/dismissed/local-findings counts and most-active ID/run count. Preserve existing metric names and meanings as defined above.
`AgentPerfRow.agent_id` becomes nullable for the orphan bucket (intentional contract widening); cost segments gain stable `key` independent of display label. `AgentStats` keeps non-null identity; its metric fields match the corresponding global row. Existing trend shapes remain unchanged.
History response: `{period,total,page,page_size:50,items:[{run_id,ran_at,status,source,pr_id,repo_id,pr_number,tokens_in,tokens_out,cost_usd,findings_count,trace_available}]}`; unavailable metadata is null, trace availability is factual. Summary/detail contracts must expose enough coverage to render every denominator, never require client-side recomputation from history.
No configuration variable, migration or billing provenance fabrication is needed. Server shared contracts are authoritative and mirrored to the client.

## Untrusted inputs
IDs, bounds and page are schema-validated; workspace comes from authenticated context, never query input. Names, model identifiers and stored finding text are untrusted display data: render as text, never execute/HTML-inject or send to a model. Links use validated internal IDs; this feature adds no arbitrary external URL navigation.

## Sources and open questions
Sources: supplied `brief-perf-spec.md`; `hwbonus_transcript.txt`; all frames `hwbonus_001.jpg`–`hwbonus_049.jpg` inspected in sequence (dashboard, agents, Stats/history/trace, skill screens, range changes and expansion); `codex/out-hw.md` section 2; repository references above. Video mock values do not define aggregation formulas.
Open questions: none; defaults and build adjustments are approved.
