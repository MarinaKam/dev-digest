# PR Why + Risk Brief — Implementation Plan

## Overview
The PR Overview tab gets a **PR Brief** block. With no brief stored it shows a
"Generate brief" button. One click makes exactly one structured model call over
facts that are already stored or computed without a model: the stored Intent,
the blast summary and callers, the changed files with their Smart Diff roles,
the PR title and description, the linked issue and the attached specs. Hunk
bodies and file contents never reach the model. The result is a banner (summary,
the latest review's verdict and score, the brief's own cost, a refresh control),
**Risk areas** under the Intent card, and **Review focus** (`file:line — reason`)
across the full width. Every path the model names is checked against the PR's
files and the blast map. The brief is cached per PR in `pr_brief.json`, bound to
the head SHA, and marked stale when the PR moves on. A focus item or a risk
reference opens Files changed at that file and line.

Spec: `specs/2026-12-06-pr-brief.md` (SPEC-2026-12-06-pr-brief, Status:
approved, approved by the user).

## Execution mode
multi-agent — chosen by the planner, confirmed by the user — 12 tasks over
`server/` and `client/`; Phase 1 runs four tasks at once, Phase 2 three, Phase 3
three, Phase 4 two. Single-agent stays possible: run the tasks in ID order.

### Rules every implementer brief repeats
- No live app: never open `localhost:3000` / `localhost:3001`, never run SQL,
  seeds or migrations against the development database, never click Generate,
  Remove, Delete, Save or Run in the running app. Verification is the package
  checks and test suites below. The running app is driven later only by the
  `demo-video` skill, with every data-changing step approved by the user first.
- No `isolation: "worktree"`, no remote isolation, nothing under
  `.claude/worktrees/`: every implementer works on `feat/l05-homework` in the
  project root (`/Users/marie/WebstormProjects/dev-digest-pr-brief`); Owned
  paths keep them apart. Implementers make no git writes.
- No installs. No `pnpm db:generate` / `db:migrate`: this plan has **no schema
  change** (`pr_brief(pr_id, json)` exists, `server/src/db/schema/reviews.ts:60`,
  and the head SHA lives inside the JSON).
- Never edit lock files, existing files in `server/src/db/migrations/`, any
  `.env`, or the spec.
- Lint is Biome: fix touched lines by hand; never `biome lint --write`; never add
  a file to `biome.json` `overrides`. Warnings must not grow over the baseline.
- `@devdigest/shared` edits are made in `server/src/vendor/shared` and mirrored
  byte-for-byte into `client/src/vendor/shared` in the same task.

## Decisions
- Q1 (AC-27, how to test the 429): the global rate-limit plugin is not
  registered when `NODE_ENV=test` (`server/src/app.ts:96`), so `app.inject`
  sees no route limit. → default taken (by the user): one integration case
  builds a second app instance with `{ ...loadConfig(...), nodeEnv: 'development' }`
  against the test's disposable database so the plugin is on, and asserts the
  11th `POST /pulls/:id/brief` within a minute gets 429. If `loadConfig` or
  `buildApp` refuses that config, fall back to a unit test that registers the
  brief routes on a bare Fastify instance with an `onRoute` hook and asserts
  `config.rateLimit` equals `{ max: 10, timeWindow: '1 minute' }`; record which
  path was taken in the task report. (T7)
- Q2 (AC-12, when `linked_issue` is missing): → default taken (by the user):
  `linked_issue` goes into `missing` only when the PR body has a `#N` reference
  (the same regex as `OctokitGitHubClient.resolveLinkedIssue`,
  `server/src/adapters/github/octokit.ts:128`, copied into `brief/constants.ts`,
  not imported from the adapter) **and** no issue came back — whether the PR
  detail refresh failed or only the issue fetch did. A body with no reference is
  never marked. (T6 helper `isLinkedIssueMissing`, T7)
- REC1: per-PR in-flight promise map so a second POST joins the running
  generation (as `IntentService.computeOnce`,
  `server/src/modules/intent/service.ts:162`), plus an in-memory last-error map
  read **before** the stored row (as `OnboardingService.view`,
  `server/src/modules/onboarding/service.ts:71`). Both are `static` on
  `BriefService` (single API instance, spec Non-goals). → adopted (T7)
- REC2: move `normalizePath`, `classifyFile` and the role patterns/rule order
  from `smart-diff/helpers.ts` / `smart-diff/constants.ts` to
  `server/src/modules/_shared/file-role.ts`; smart-diff imports them from there.
  Needed because `lint:arch` forbids `brief` importing a sibling module
  (`server/.dependency-cruiser.cjs:73`). → adopted (T2)
- REC3: container getters `pulls` (`PullsService`) and `blast` (`BlastService`);
  `PullsService.refreshDetail()` returns `{ detail, refreshed }` and `detail()`
  delegates to it, so the brief can tell "GitHub offline" from "no link".
  → adopted (T3, T5)
- REC4: one read on `AgentsRepository`: the context paths of the workspace's
  enabled agents and of their enabled linked skills, in one query. → adopted (T4)
- REC5: the `brief` module is the one writer of `pr_brief`; add it to the
  table-ownership list in `server/AGENTS.md` and document both routes in
  `server/README.md`. → adopted (T12)
- D-plan-1 (technical): POST is synchronous (it returns the `BriefView` after
  the generation, spec Routes). The client still polls `GET` every 2 s while it
  answers `status: "generating"`, so a reload during a generation (AC-4) shows
  the skeleton and then the result.
- D-plan-2 (technical): `brief.head_sha` is `pull_requests.head_sha` read at the
  start of the generation, the same column the stale check reads
  (`stale = brief.head_sha !== pull.headSha`). `PullsRepository.replaceDetail`
  does not update `head_sha` (`server/src/modules/pulls/repository.ts:99-107`),
  so taking the SHA from the fresh GitHub detail would mark a new brief stale at
  once whenever the list sync lags.
- D-plan-3 (technical): the brief keeps its own LLM-error classifier in
  `brief/helpers.ts` (`ConfigError` / missing key → `llm_unavailable`; timeout,
  abort, transport error → `llm_failed`; `structured_output_invalid` / Zod
  failure / post-parse validation failure → `brief_invalid_output`). The
  onboarding one cannot be imported (sibling module) and maps to other codes.
- D-plan-4 (technical): blast counts as **missing** (AC-11) when
  `container.blast.get` throws, or when the answer is `degraded` with a reason
  other than `index_partial` and has no changed symbols and no callers. A
  `partial` index counts as present and its files join the allowed paths (EC-5).
- D-plan-5 (technical): the model-output schema `BriefModelOutput` has no count
  or length limits (strict JSON-schema mode handles them poorly); the caps of
  AC-22 are applied after validation by `capAndOrder`, so an over-long answer is
  trimmed, not rejected.
- D-plan-6 (technical): the diff target is passed down the shared diff viewer as
  one optional prop `target?: { path: string; line: number | null }`
  (`DiffViewer` → `SmartDiffGroup` → `FileCard` → `CodeLine`); the viewer never
  reads the URL itself (`components/` does not know routes).
- D-plan-7 (user review): the banner reuses `VerdictBanner`
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner/VerdictBanner.tsx`);
  its props `verdict`, `summary`, `score`, `findingsCount`, `blockers`,
  `costUsd`, `tokensIn`, `tokensOut` already match the brief banner. It gains
  one optional prop `actions?: ReactNode` (the refresh control and the stale
  marker), rendered in the title row; absent → today's output unchanged.
  `BriefBanner` is a thin wrapper that only handles the states `VerdictBanner`
  does not: none (Generate), generating (skeleton), ready without a completed
  review (summary + cost + actions, AC-30), and error. It does not re-assemble
  `VERDICT_META` or `CircularScore`. (T10)
- D-plan-8 (user review): attached specs are read with `readCloneDocStrict`
  (`server/src/platform/clone-docs.ts:73`), as review runs do
  (`server/src/modules/reviews/run-executor.ts:283`), not `readCloneFile`. A
  path that reads `{ ok: false, reason: 'missing' | 'unreadable' }` is skipped
  (not sent, not an error). As the spec defines (AC-13, Provenance "none /
  unreadable / no clone"), `specs` goes into `missing` when the repo has no
  clone or clone folder, when no paths are attached, or when every attached
  path was skipped; one readable path means specs are present. The brief
  contract has no per-path skipped list, so skipped paths are not reported
  further. (T7)
- D-plan-9 (user review): `components/diff-viewer` never reads the `brief`
  message namespace. The "line outside the changed lines" text is translated
  in `DiffTab` (`useTranslations("brief")`) and passed down as a prop
  (`outsideNote: string`) with the target, `DiffViewer` → `SmartDiffGroup` →
  `FileCard`. The key itself is still added by T8 in `brief.json`. (T8, T9)
- D-plan-10 (user decision): the brief's model call turns reasoning off, as
  onboarding does (`server/src/modules/onboarding/constants.ts:29`
  `LLM_REASONING = { effort: 'none' }`, passed at
  `server/src/modules/onboarding/service.ts:189`). `brief/constants.ts`
  exports its own `BRIEF_LLM_REASONING: { effort: ReasoningEffort } = { effort: 'none' }`
  (type from `@devdigest/shared`, `server/src/vendor/shared/adapters.ts:52`;
  not imported from onboarding, a sibling module). `completeStructured` gets
  `reasoning: BRIEF_LLM_REASONING`. The `brief: generated` record carries
  `reasoning_tokens` next to `tokens_out`, from `answer.reasoningTokens ?? null`
  (as `onboarding/service.ts:208`); null means none reported, never 0. Log
  field only; `PrBrief` is unchanged. Tested in `brief.it.test.ts` (the
  counting mock records the request: `req.reasoning` equals `{ effort: 'none' }`,
  as `server/test/onboarding-service.test.ts:117`) and `brief-helpers.test.ts`
  (`toBriefLogRecord`: reasoning 12 → 12, absent → null; `MockLLMProvider`
  accepts `reasoningTokens`, `onboarding-service.test.ts:147`). (T6, T7)
- D-plan-11 (user decision, after `ee27f26`): a `structured_output_invalid`
  error carries the paid call's `tokensIn` / `tokensOut` / `costUsd`. The
  `brief: failed` record for a schema failure logs them as `tokens_in`,
  `tokens_out`, `cost_usd`. Null only when the error carries no usage (cost:
  no cost), never 0 in place of unknown. Any other failure (no key, timeout,
  transport, pre-call) logs null usage. The brief keeps its own pure
  `failedUsage(err)` in `brief/helpers.ts` with the rule of `usageOf` in
  `server/src/modules/intent/service.ts:298` and
  `server/src/modules/onboarding/service.ts:238` (sibling modules, not
  importable; `conventions/service.ts:167` applies it inline). The stored brief
  stays untouched on failure (AC-19). (T6, T7)

## AC coverage
| AC | Tasks | Test that proves it |
|---|---|---|
| AC-1 | T7, T10 | `server/test/brief.it.test.ts` "GET with no brief → status none, brief null"; `OverviewTab/OverviewTab.test.tsx` "none: PR Brief label and Generate brief button" |
| AC-2 | T7, T8, T10 | `brief.it.test.ts` "GET during a gated generation → generating"; `BriefBanner/BriefBanner.test.tsx` "generating: skeleton with aria-busy in summary, Risk areas and Review focus" |
| AC-3 | T7 | `brief.it.test.ts` "two concurrent POSTs → one model call, one `brief: generated` record, identical bodies" |
| AC-4 | T7, T8 | `brief.it.test.ts` "GET generating until release, then ready"; `client/src/lib/hooks/brief.test.ts` "briefPollInterval: 2000 while generating, false otherwise" |
| AC-5 | T7, T10 | `brief.it.test.ts` "POST then GET carry the same brief and generated_at; a second success replaces it"; `OverviewTab.test.tsx` "ready: summary, Risk areas, Review focus rendered" |
| AC-6 | T3, T7 | `server/test/pulls-refresh-detail.test.ts` "refreshed: true writes pr_files; GitHub throws → stored detail, refreshed: false"; `brief.it.test.ts` "GitHub offline → generation runs on stored files" |
| AC-7 | T7 | `brief.it.test.ts` "no pr_files after refresh → 422 pr_files_unavailable, zero model calls" |
| AC-8 | T6 | `server/test/brief-helpers.test.ts` "buildBriefInput takes only the Provenance inputs"; `server/test/brief-prompt.test.ts` "no patch text and no file content in any message" |
| AC-9 | T6 | `brief-prompt.test.ts` "changing only patch text leaves the messages and token count unchanged" |
| AC-10 | T6, T7 | `brief.it.test.ts` "no pr_intent row → exactly one model call (the brief's), missing contains intent, no pr_intent row written" |
| AC-11 | T6, T7 | `brief-helpers.test.ts` "blastFacts: throw / degraded no_data → missing blast, blast_summary null; partial → present" |
| AC-12 | T3, T6, T7 | `brief-helpers.test.ts` "isLinkedIssueMissing: ref + no issue → true; no ref → false"; `brief.it.test.ts` "GitHub offline, body 'Fixes #12' → missing linked_issue; online, no ref → not missing" |
| AC-13 | T4, T6, T7 | `server/test/agents-context.it.test.ts` "enabledPromptContextPaths: disabled agent and disabled skill excluded"; `brief-helpers.test.ts` "shared path appears once"; `brief.it.test.ts` "no clone → missing specs; every attached path missing or unreadable (readCloneDocStrict) → missing specs; one readable path → specs present, the others skipped" |
| AC-14 | T6 | `brief-helpers.test.ts` "fitBriefToBudget: trims in NFR-1 order, stops when it fits, records trimmed[]; never-trimmed over budget → files_capped" |
| AC-15 | T6 | `brief-prompt.test.ts` "system message holds the English-output rule" |
| AC-16 | T7 | `brief.it.test.ts` "failing provider → one request, no reprompt; log attempts: 1" (mock counts `completeStructured` calls and asserts `maxRetries: 0`, `transportRetries: 0`) |
| AC-17 | T7 | `brief.it.test.ts` "workspace override → log provider/model equal the override; none → openai / gpt-4.1" |
| AC-18 | T6, T7 | `brief-helpers.test.ts` "classifyBriefError: structured_output_invalid → brief_invalid_output"; `brief.it.test.ts` "malformed answer → 502 brief_invalid_output"; `brief.it.test.ts` "schema failure → `brief: failed` record carries the error's tokens_in / tokens_out / cost_usd (cost null only when the error has none, never 0)" |
| AC-19 | T6, T7, T10 | `brief.it.test.ts` "failure keeps the old brief; GET → old brief + last_error; no key → 503 llm_unavailable, zero calls; provider error text redacted"; `BriefBanner.test.tsx` "error with old brief: message + not-refreshed note, old brief visible" |
| AC-20 | T6, T7 | `brief-helpers.test.ts` "toBriefLogRecord has every AC-20 field plus reasoning_tokens after tokens_out; cost and reasoning null stay null"; "failedUsage: structured_output_invalid with usage → values; without → null; other errors → null"; `brief.it.test.ts` "exactly one `brief: generated` / `brief: failed` record per generation; the request carries reasoning { effort: 'none' }; a schema failure logs its paid usage" |
| AC-21 | T6 | `brief-helpers.test.ts` "checkPaths: invented path dropped and counted in dropped_refs; risk dropped only when no ref remains; blast caller file allowed" |
| AC-22 | T6 | `brief-helpers.test.ts` "capAndOrder: 9 items → 6; summary cut at 600; risks high→medium→low, stable" |
| AC-23 | T7, T10 | `brief.it.test.ts` "GET with a stored brief → ready, zero model calls, no log record" |
| AC-24 | T6, T7 | `brief.it.test.ts` "brief.head_sha equals pull_requests.head_sha at generation" |
| AC-25 | T7, T10 | `brief.it.test.ts` "head_sha changed → stale true, no generation"; `BriefBanner.test.tsx` "stale marker shows 'Stale — generated for' + 7-char sha in the actions slot, with and without a review" |
| AC-26 | T7, T10 | `brief.it.test.ts` "second POST → newer generated_at, second log record"; `BriefBanner.test.tsx` "refresh control in the actions slot calls generate" |
| AC-27 | T7 | `brief.it.test.ts` "11th POST in a minute → 429" (or the route-config fallback of Q1) |
| AC-28 | T10 | `OverviewTab.test.tsx` "ready: banner, then Intent with Risk areas under it beside Blast radius, then Review focus with count = review_focus.length" |
| AC-29 | T10 | `BriefBanner/helpers.test.ts` "pickLatestReview: newest completed `kind: review` across agents by created_at; findings and blockers counted as the Agent runs tab does"; `BriefBanner/BriefBanner.test.tsx` "with a review → renders VerdictBanner with that verdict, counts and score, brief summary" |
| AC-30 | T10 | `BriefBanner.test.tsx` "no completed review → summary only, no verdict text, no score ring (VerdictBanner not rendered)" |
| AC-31 | T10 | `BriefBanner.test.tsx` "cost line = brief cost_usd and tokens_in → tokens_out; null cost → —" (through VerdictBanner's existing cost line, and the summary-only branch's own `RunCostBadge`); `VerdictBanner/VerdictBanner.test.tsx` existing cost tests stay green |
| AC-25/26 slot | T10 | `VerdictBanner/VerdictBanner.test.tsx` new "actions slot: renders the passed node; absent → nothing extra" (all existing cases unchanged and green) |
| AC-32 | T10 | `RiskAreas/RiskAreas.test.tsx` "each risk: severity-coloured kind icon, title, refs as path[:start[-end]]" |
| AC-33 | T10 | `RiskAreas.test.tsx` "expand toggles aria-expanded and the explanation" |
| AC-34 | T10 | `ReviewFocus/ReviewFocus.test.tsx` "items in stored order as file:line — reason" |
| AC-35 | T10 | `BriefMissingInputs/BriefMissingInputs.test.tsx` "missing [intent, blast] → two lines" |
| AC-36 | T10 | `OverviewTab.test.tsx` "brief renders while both cards are empty" |
| AC-37 | T8, T10 | every brief component test renders with `messages/en/brief.json`; `client/src/lib/brief-messages.test.ts` "existing keys kept, new keys present" |
| AC-38 | T8, T9, T10 | `ReviewFocus.test.tsx` "click changed file → one setMany with tab=diff, file, line"; `client/src/lib/query-params.test.ts` "setMany: one router.replace, keeps order=original"; `DiffTab/DiffTab.test.tsx` "file+line params → group and card open, row highlighted, scrollIntoView called" |
| AC-39 | T10 | `RiskAreas.test.tsx` "ref with start line → navigates to start; ref without line → file only" |
| AC-40 | T10 | `ReviewFocus.test.tsx` / `RiskAreas.test.tsx` "blast-only file → no navigation, inline 'File not in this PR's diff'" |
| AC-41 | T8, T9 | `components/diff-viewer/FileCard/FileCard.test.tsx` "target line not among shown lines → card open, header scrolled, the `outsideNote` prop text rendered" (no `brief` messages loaded in that test); `DiffTab/DiffTab.test.tsx` "line outside → DiffTab passes the translated `brief` note down and it is shown" |
| AC-42 | T8, T9 | `query-params.test.ts` "setMany keeps other params"; `DiffTab.test.tsx` "order=original survives with file/line" |
| AC-43 | T1 | `server/test/contracts.test.ts` "PrBrief / BriefView parse the spec shapes"; `client/src/vendor/shared/contracts/brief.ts` byte-identical (T1 Acceptance `diff`); route response schema `BriefView` (T7) |

## Affected modules & contracts
- `server/src/vendor/shared/contracts/brief.ts` + client mirror — contract change (T1).
- `server/src/modules/_shared/file-role.ts` (new) and `smart-diff` — role classifier moved, behaviour unchanged (T2).
- `server/src/modules/pulls/service.ts` — `refreshDetail` (T3).
- `server/src/modules/agents/repository.ts` — one read (T4).
- `server/src/platform/container.ts` — getters `pulls`, `blast` (T5).
- `server/src/modules/brief/` (new module) + `server/src/modules/index.ts` (T6, T7).
- `client/src/lib/hooks/brief.ts` (new), `client/src/lib/query-params.ts`, `client/messages/en/brief.json`, fixtures (T8).
- `client/src/components/diff-viewer/**` and `DiffTab/` — open at file and line (T9).
- `OverviewTab/`, an optional `actions` slot on the existing `VerdictBanner/`,
  and new route-private components (T10).
- **Contracts — explicit callout:** the existing `PrBrief` schema
  (`brief.ts:169-176`, `{ intent, blast, risks, history }`) is **replaced** by
  the spec's shape. Checked: nothing in `server/src`, `client/src`,
  `mcp-server/src` or `server/test` imports `PrBrief` today, so no consumer
  breaks. `Intent`, `Risk`, `RiskSeverity`, `Risks`, `PrHistory`, `BlastRadius`
  and every other export stay unchanged. New: `ReviewFocusItem`,
  `BriefModelOutput`, `BriefMissing`, `BriefStatus`, `BriefErrorCode`,
  `BriefError`, `BriefView`.

## Architecture changes
- `server/src/modules/brief/types.ts` — Domain — `BriefFacts`, `BriefFile`
  (`path`, `additions`, `deletions`, `role`), `BriefGeneration` outcome, log
  record type. No row types.
- `server/src/modules/brief/constants.ts` — Domain — budget 8000, caps
  (6 / 6 / 600), timeout 60 000 ms, `BRIEF_FEATURE_ID = 'risk_brief'`,
  `BRIEF_LLM_REASONING = { effort: 'none' }` (D-plan-10),
  `PROVIDER_KEY`, the issue-reference regex, trim-step names
  (`specs`, `linked_issue_body`, `description`, `blast_callers`,
  `secondary_files`, `files_capped`), rate limit.
- `server/src/modules/brief/helpers.ts` — Domain — pure rules: fact building,
  `fitBriefToBudget(facts, count, system)`, `checkPaths`, `capAndOrder`,
  `isLinkedIssueMissing`, `blastFacts`, `classifyBriefError`, `failedUsage`, `toPrBrief`,
  `toBriefView`, `toBriefLogRecord`, `parseStoredBrief` (EC-18: invalid JSON →
  `null`).
- `server/src/modules/brief/prompt.ts` — Domain — system text with the
  English-output rule and the output contract; user message with every
  untrusted text inside `wrapUntrusted()` from `@devdigest/reviewer-core`.
- `server/src/modules/brief/repository.ts` — Infrastructure — `get(prId)` /
  `upsert(prId, brief)` on `pr_brief` only; returns `unknown` JSON to the
  service, which parses it with `parseStoredBrief`.
- `server/src/modules/brief/service.ts` — Application — `view()` and
  `generate()`; reaches pulls, blast, intent storage, agents, repos, settings,
  tokenizer and LLM only through the `Container` (accepted deviation).
- `server/src/modules/brief/routes.ts` — Edge — `GET` / `POST /pulls/:id/brief`.

```mermaid
sequenceDiagram
  participant R as brief/routes.ts
  participant S as BriefService
  participant C as Container
  participant H as brief/helpers + prompt
  participant L as LLM provider
  participant D as BriefRepository (pr_brief)
  R->>S: generate(workspaceId, prId)
  alt in flight for prId
    S-->>R: same promise (join)
  else
    S->>C: pullsRepo.getById, pulls.refreshDetail, reviewRepo.getIntent, blast.get, agentsRepo.enabledPromptContextPaths, reposRepo.getById
    S->>H: buildBriefFacts, fitBriefToBudget, buildBriefMessages
    S->>L: completeStructured (maxRetries 0, transportRetries 0, reasoning none, 60 s signal)
    S->>H: checkPaths, capAndOrder, toPrBrief
    S->>D: upsert
    S-->>R: BriefView ready (or AppError, previous brief kept)
  end
```
The service gathers facts through the container (no sibling-module import),
keeps every decision in pure helpers, and makes the single paid call between
the two.

## Phased tasks

### Phase 1 — contracts and server prerequisites (parallel)

#### T1 — Shared brief contracts and client mirror
- Action: In `server/src/vendor/shared/contracts/brief.ts` add
  `ReviewFocusItem = { file: z.string(), line: z.number().int().min(1), reason: z.string() }`,
  `BriefModelOutput = { summary, risks: z.array(Risk), review_focus: z.array(ReviewFocusItem) }`,
  `BriefMissing = z.enum(['intent','blast','specs','linked_issue'])`,
  `BriefStatus = z.enum(['none','generating','ready'])`,
  `BriefErrorCode = z.enum(['llm_unavailable','llm_failed','brief_invalid_output','pr_files_unavailable'])`,
  `BriefError = { code: BriefErrorCode, message: z.string() }`, and replace
  `PrBrief` with `{ summary, risks, review_focus, intent: Intent.nullable(),
  blast_summary: z.string().nullable(), missing: z.array(BriefMissing),
  head_sha, generated_at, model, tokens_in: int, tokens_out: int,
  cost_usd: z.number().nullable() }`; `BriefView = { status, brief: PrBrief.nullable(),
  stale: z.boolean(), current_head_sha: z.string(), last_error: BriefError.nullable() }`.
  No length/count limits in `BriefModelOutput` (D-plan-5). Update the
  `index.ts` header comment line for `contracts/brief`. Copy both files
  byte-for-byte to `client/src/vendor/shared/`. Add parse cases to
  `server/test/contracts.test.ts`.
- Module: `server/src/vendor/shared` + `client/src/vendor/shared`
- Type: backend
- Skills to use: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`,
  `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/contracts/brief.ts`,
  `client/src/vendor/shared/index.ts`, `server/test/contracts.test.ts`
- Depends-on: none
- Covers: AC-43 (enables all others)
- Known gotchas: the client copy is never edited alone (`client/AGENTS.md`);
  the web app imports shared values only as `import type` except in
  `src/test/fixtures/` (`client/INSIGHTS.md` 2026-11-27).
- Risk: low
- Acceptance: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` prints nothing;
  in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm exec vitest run test/contracts.test.ts` green;
  in `client/`: `pnpm typecheck` green.

#### T2 — Move the file-role classifier to `_shared`
- Action: Create `server/src/modules/_shared/file-role.ts` with
  `normalizePath`, `classifyFile` and the `ROLE_PATTERNS` / `RULE_ORDER` they
  need, moved (not copied) from `smart-diff/helpers.ts` and
  `smart-diff/constants.ts`. `smart-diff` imports them from `_shared`;
  `ROLE_ORDER` (group display order) stays in smart-diff. Update the imports of
  the existing tests. Behaviour unchanged.
- Module: `server/src/modules/_shared`, `server/src/modules/smart-diff`
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/_shared/file-role.ts` (new),
  `server/src/modules/smart-diff/helpers.ts`, `server/src/modules/smart-diff/constants.ts`,
  `server/test/smart-diff-classify.test.ts`, `server/test/smart-diff-helpers.test.ts`
- Depends-on: none
- Covers: AC-8, AC-14 (enables: roles for the input and trimming)
- Known gotchas: rule order boilerplate → tests → wiring → docs, fallback
  `core` must stay identical (`server/INSIGHTS.md` 2026-11-29); `lint:arch`
  forbids a sibling-module import, `_shared` is allowed.
- Risk: low
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`,
  `pnpm exec vitest run test/smart-diff-classify.test.ts test/smart-diff-helpers.test.ts` green with the same test count as before.

#### T3 — `PullsService.refreshDetail` with a refreshed flag
- Action: Add `refreshDetail(workspaceId, prId, log?): Promise<{ detail: PrDetail; refreshed: boolean }>`
  holding today's `detail()` body (GitHub first, `replaceDetail`, fallback to
  stored files/commits with `refreshed: false`); `detail()` returns
  `(await this.refreshDetail(...)).detail`. No behaviour change for
  `GET /pulls/:id`. Unit test with a container literal (fake `github()`,
  `pullsRepo`, `reposRepo`).
- Module: `server/src/modules/pulls`
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/pulls/service.ts`, `server/test/pulls-refresh-detail.test.ts` (new)
- Depends-on: none
- Covers: AC-6, AC-12
- Known gotchas: a container literal in a test lacks every getter it does not
  set (`server/INSIGHTS.md` 2026-11-27); `pr_files` is filled only by the detail
  fetch (`server/INSIGHTS.md` 2026-12-01).
- Risk: low
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`,
  `pnpm exec vitest run test/pulls-refresh-detail.test.ts` green; the two cases
  "GitHub ok → refreshed: true, replaceDetail called" and "github() throws →
  refreshed: false, stored files" pass.

#### T4 — Enabled agents' context paths in one read
- Action: Add `AgentsRepository.enabledPromptContextPaths(workspaceId): Promise<{ agents: string[][]; skills: string[][] }>`
  (or a flat structure that `mergeContextPaths` accepts): `context_paths` of
  every agent with `enabled = true` in the workspace, plus `context_paths` of
  their linked skills with `skills.enabled = true`. Read only. Extend
  `server/test/agents-context.it.test.ts`.
- Module: `server/src/modules/agents`
- Type: backend
- Skills to use: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/modules/agents/repository.ts`, `server/test/agents-context.it.test.ts`
- Depends-on: none
- Covers: AC-13
- Known gotchas: every query scopes by `workspace_id`; `agents` and `skills`
  write their own `context_paths` (the brief only reads); fixture names must not
  collide with seed data (`server/INSIGHTS.md` 2026-11-27 Recurring Errors).
- Risk: low
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`,
  `pnpm exec vitest run test/agents-context.it.test.ts` green (needs Docker),
  including "disabled agent excluded, disabled skill excluded, another
  workspace excluded".

### Phase 2 — composition root, brief domain, client data layer (parallel)

#### T5 — Container getters `pulls` and `blast`
- Action: In `server/src/platform/container.ts` add lazy getters
  `get pulls(): PullsService` and `get blast(): BlastService` (one instance per
  container, like `intent`). Nothing else changes in the file.
- Module: `server/src/platform`
- Type: backend
- Skills to use: onion-architecture
- Owned paths: `server/src/platform/container.ts`
- Depends-on: T3
- Covers: AC-6, AC-11 (enables)
- Known gotchas: hotspot file, this task is its only owner; cycles through the
  container are the only ones `lint:arch` allows.
- Risk: low
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`,
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` green.

#### T6 — Brief domain: constants, types, helpers, prompt
- Action: Create `server/src/modules/brief/{constants,types,helpers,prompt}.ts`
  per "Architecture changes":
  - `buildBriefFacts` from: stored Intent or null, blast answer or error,
    changed files with role (role given by the caller), title, description,
    linked issue (`number`, `title`, `body`, `state`) or null, specs
    `{path,text}[]`; returns facts plus `missing[]` (`intent`, `blast` per
    D-plan-4, `specs` when none read, `linked_issue` per Q2 via
    `isLinkedIssueMissing(body, linkedIssue)`).
  - `fitBriefToBudget(facts, count, systemText, budget=8000)`: counts **all**
    messages; trims in NFR-1 order (specs largest first → linked-issue body →
    description → blast callers to top by count, summary kept → per-file lines
    of `boilerplate`/`docs`/`tests` replaced by per-role counts), re-counting
    after each step; never trims Intent, `core`/`wiring` lines, blast summary,
    title; if still over, keeps the `core`/`wiring` files with the most changed
    lines and records `files_capped`. Returns `{ facts, tokens, trimmed[] }`.
  - `buildBriefMessages(facts)` in `prompt.ts`: system message with the English
    rule ("Answer in English regardless of the language of the PR text"), the
    output fields, "use only paths from the file list"; user message with
    every untrusted text (title, description, issue title/body, spec text,
    Intent text, file paths) in `wrapUntrusted()`. Files are rendered as
    `path +A −D role` only; the `patch` field is never read.
  - `checkPaths(output, allowed)`: parse each `file_refs` entry
    (`path`, `path:start`, `path:start-end`), drop refs and focus items whose
    path is not allowed, drop a risk with no refs left, count `dropped_refs`.
    Allowed = PR files ∪ blast changed-symbol files ∪ caller files.
  - `capAndOrder`: 6 risks ordered high → medium → low (stable), 6 focus items
    in model order, summary cut to 600 chars.
  - `classifyBriefError(err, signal)` (D-plan-3), `failedUsage(err)`
    (D-plan-11), `toPrBrief`, `toBriefView`
    (`stale = brief.head_sha !== currentHeadSha`), `parseStoredBrief`
    (`PrBrief.safeParse`, invalid → null, EC-18), `toBriefLogRecord` (AC-20
    fields plus `reasoning_tokens` after `tokens_out` (D-plan-10), snake_case,
    `cost_usd` / `reasoning_tokens` null when unknown, usage from
    `failedUsage` on a schema failure, no prompt text).
  Unit tests in `server/test/brief-helpers.test.ts` and
  `server/test/brief-prompt.test.ts` (use a fake `count` that is
  `text.length / 4` and the real tokenizer once).
- Module: `server/src/modules/brief`
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/brief/constants.ts`, `server/src/modules/brief/types.ts`,
  `server/src/modules/brief/helpers.ts`, `server/src/modules/brief/prompt.ts`,
  `server/test/brief-helpers.test.ts`, `server/test/brief-prompt.test.ts`
- Depends-on: T1
- Covers: AC-8, AC-9, AC-11, AC-12, AC-13, AC-14, AC-15, AC-18, AC-20, AC-21, AC-22, AC-24
- Known gotchas: pure files may not import a repository, service, container,
  `db` or adapter (`.dependency-cruiser.cjs:82`); every token count goes through
  `Tokenizer.count` (quadratic-BPE guard, `server/INSIGHTS.md` 2026-12-06);
  a module with its own messages needs its own language rule
  (`server/INSIGHTS.md` 2026-12-03); provider error text goes through
  `redactSecrets` + `oneLine` before any message.
- Risk: medium (budget loop and path parsing)
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`,
  `pnpm exec vitest run test/brief-helpers.test.ts test/brief-prompt.test.ts`
  green, with the cases named in the AC coverage table, including the
  `failedUsage` and `reasoning_tokens` cases of the AC-20 row.

#### T8 — Client data layer, URL helper, messages, fixtures
- Action:
  - `client/src/lib/hooks/brief.ts`: `briefKeys.view(prId)`, `BRIEF_POLL_MS = 2000`,
    `briefPollInterval(view)` (2000 while `generating`, else false),
    `useBrief(prId)` (GET, `retry: false`, `refetchInterval` from the rule),
    `useGenerateBrief(prId)` (POST; before the request sets the cache to
    `status: "generating"` keeping `brief`; on success writes the returned
    view; on error invalidates the view so `last_error` is read; `meta:
    { toastErrors: false }`). Test `client/src/lib/hooks/brief.test.ts`.
  - `client/src/lib/query-params.ts`: add `setMany(values: Record<string, string | null>)`,
    one `router.replace` keeping other params. Test `client/src/lib/query-params.test.ts`.
  - `client/messages/en/brief.json`: keep every existing key; add the keys of the
    spec's Messages list (block label "PR Brief", "Generate brief", refresh,
    "Risk areas", "Review focus — read these first", focus count, "No focus
    items.", stale "Stale — generated for {sha}", one missing line per input
    (`missing.intent` "Generated without Intent: none stored for this PR",
    `missing.blast`, `missing.specs`, `missing.linkedIssue`), "File not in this
    PR's diff", `lineOutsideNote` (read by `DiffTab`, never by
    `components/diff-viewer`, D-plan-9), error texts per code, "Not refreshed — showing
    the previous brief", expand/collapse accessible names). Test
    `client/src/lib/brief-messages.test.ts` (old keys still present, new keys
    present).
  - `client/src/test/fixtures/brief.ts`: `makePrBrief`, `makeBriefView`
    (strict parse, like the other fixtures); add a case to
    `client/src/test/fixtures/fixtures.test.ts`.
- Module: `client/src/lib`, `client/messages`, `client/src/test/fixtures`
- Type: ui
- Skills to use: react-best-practices, react-testing-library, next-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/brief.ts` (new), `client/src/lib/hooks/brief.test.ts` (new),
  `client/src/lib/query-params.ts`, `client/src/lib/query-params.test.ts` (new),
  `client/messages/en/brief.json`, `client/src/lib/brief-messages.test.ts` (new),
  `client/src/test/fixtures/brief.ts` (new), `client/src/test/fixtures/fixtures.test.ts`
- Depends-on: T1
- Covers: AC-2, AC-4, AC-37, AC-38, AC-41, AC-42 (enables AC-1–AC-41 in the UI)
- Known gotchas: hotspot — `brief.json` has only this owner; T9 (only in
  `DiffTab`, route code) and T10 use the keys, they do not add any. Query keys only from the factory
  (`client/INSIGHTS.md` 2026-11-27); `refetchInterval` is per observer
  (`client/INSIGHTS.md` 2026-11-28); no value import from `@devdigest/shared`
  outside fixtures; the global mutation toast is opted out with
  `toastErrors: false` (`client/INSIGHTS.md` 2026-11-28).
- Risk: low
- UI states the hook must expose: none, generating, ready, ready + stale,
  error with and without a previous brief.
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint`, `pnpm test` green,
  including the new test files.

### Phase 3 — brief service and routes, diff navigation, brief UI (parallel)

#### T7 — Brief service, repository, routes, registration
- Action:
  - `server/src/modules/brief/repository.ts`: `get(prId): Promise<unknown | null>`,
    `upsert(prId, brief: PrBrief)` (insert … on conflict do update) on `pr_brief`.
  - `server/src/modules/brief/service.ts` `BriefService(container, logger)`:
    - `view(workspaceId, prId)`: resolve the PR in the workspace (404 otherwise);
      read `running`, then `lastError`, then the row (REC1 order); return
      `toBriefView`. No external call (NFR-4).
    - `generate(workspaceId, prId, log)`: resolve the PR (404); if
      `running.get(prId)` exists return it (AC-3); otherwise store the promise,
      clear `lastError`, and run: read `headSha` from the PR row (D-plan-2) →
      `container.pulls.refreshDetail` → no files ⇒ `AppError('pr_files_unavailable', 'PR files unavailable', 422)`
      with no call (AC-7) → `container.reviewRepo.getIntent` (never computes,
      AC-10) → `container.blast.get` in try/catch → specs: `enabledPromptContextPaths`
      merged with `_shared/context-paths`, each path read with
      `readCloneDocStrict(clonePath, path)` from `src/platform/clone-docs.ts`
      (D-plan-8; as `reviews/run-executor.ts:283` does); `{ ok: false,
      reason: 'missing' | 'unreadable' }` ⇒ that path is skipped; no
      `clonePath`, clone folder gone, no attached paths, or every path skipped
      ⇒ `missing: specs` (AC-13) →
      roles via `_shared/file-role.classifyFile` → model from
      `featureModelOverride(workspaceId, 'risk_brief')` or the `FEATURE_MODELS`
      default (AC-17) → key check via `container.secrets.get` and
      `container.llm()` (`ConfigError`) ⇒ `llm_unavailable` 503, zero calls →
      `fitBriefToBudget` → one `completeStructured({ schema: BriefModelOutput,
      maxRetries: 0, transportRetries: 0, reasoning: BRIEF_LLM_REASONING,
      timeoutMs: 60000,
      signal: AbortSignal.timeout(60000) })` → `checkPaths` → `capAndOrder` →
      `toPrBrief` → `upsert`. Failures map with `classifyBriefError` to
      `AppError` (`llm_failed` 502, `brief_invalid_output` 502,
      `llm_unavailable` 503), set `lastError` to `{ code, message }` with a
      redacted one-line message, and never touch the stored row (AC-19). An
      upsert failure on a deleted PR ends as `brief: failed` (EC-19). Every
      outcome writes exactly one `brief: generated` / `brief: failed` record
      through `logger.info` / `logger.error` with `toBriefLogRecord` (AC-20);
      the success record takes `reasoningTokens: answer.reasoningTokens ?? null`
      (D-plan-10); a `brief_invalid_output` failure logs `failedUsage(err)`
      (tokens and cost of the paid call, never 0 for unknown), every other
      failure logs null usage (D-plan-11).
      `finally` removes the in-flight entry.
  - `server/src/modules/brief/routes.ts`: `GET /pulls/:id/brief` (response
    `{200: BriefView}`), `POST /pulls/:id/brief` (response `{200: BriefView}`,
    `config: { rateLimit: { max: 10, timeWindow: '1 minute' } }`); keep the path
    string on the `app.get(` / `app.post(` line. Params `IdParams` from
    `_shared/schemas`.
  - Register `brief` in `server/src/modules/index.ts`.
  - `server/test/brief.it.test.ts`: real Postgres, `MockLLMProvider` subclass
    that counts requests, can hold/release (as `GatedLLM` in
    `server/test/onboarding.it.test.ts:24`), fail, or return malformed data;
    mock GitHub online/offline via `ContainerOverrides.github`; captured logger
    records. Cases as in the AC coverage table, plus Q1's 429 case.
- Module: `server/src/modules/brief`, `server/src/modules/index.ts`
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security
- Owned paths: `server/src/modules/brief/repository.ts`, `server/src/modules/brief/service.ts`,
  `server/src/modules/brief/routes.ts`, `server/src/modules/index.ts`,
  `server/test/brief.it.test.ts` (new)
- Depends-on: T2, T4, T5, T6
- Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-10, AC-11, AC-12, AC-13,
  AC-16, AC-17, AC-18, AC-19, AC-20, AC-23, AC-24, AC-25, AC-26, AC-27, AC-43
- Known gotchas: a missing key arrives by two paths (`secrets.get` empty or
  `container.llm` throws `ConfigError`, `server/INSIGHTS.md` 2026-12-06);
  `transportRetries: 0` is needed for exactly one request, and OpenRouter
  ignores `timeoutMs`, so pass `signal` (`server/INSIGHTS.md` 2026-12-06);
  a response built inside `try` still carries in-flight state the `finally`
  clears (`server/INSIGHTS.md` 2026-11-28); clone reads go through the guarded
  helpers in `src/platform/` (symlinks out of the clone read nothing,
  `server/INSIGHTS.md` 2026-11-28) — `readCloneDocStrict` never throws and also
  refuses invalid UTF-8; a schema failure was paid for: log its usage
  (`ee27f26`, `intent/service.ts:223-230`); integration tests run from the SQL
  migrations, which already hold `pr_brief`; hotspot `modules/index.ts` has
  only this owner; `pnpm typecheck` does not check `test/` (`server/INSIGHTS.md`
  2026-12-06).
- Risk: medium (concurrency and error mapping)
- Acceptance: in `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`,
  `pnpm exec vitest run --exclude '**/*.it.test.ts'`, and
  `pnpm exec vitest run test/brief.it.test.ts` (Docker) green; the grep
  `grep -rnE '\$inferSelect' src/modules/brief` prints nothing.

#### T9 — Files changed opens at a file and line
- Action:
  - `DiffTab/constants.ts`: `FILE_PARAM = "file"`, `LINE_PARAM = "line"`.
    `DiffTab/helpers.ts`: `parseDiffTarget(file, line, files)` → target only when
    `file` matches a changed path; a non-integer or < 1 line becomes `null`.
    `DiffTab.tsx` passes `target` and `outsideNote={tb("lineOutsideNote")}`
    (`tb = useTranslations("brief")`, D-plan-9) to `DiffViewer`; the order
    toggle is untouched, so `order=original` survives (AC-42).
  - `components/diff-viewer`: `DiffViewer` forwards `target` and
    `outsideNote: string` (both optional); no file under
    `components/diff-viewer` calls `useTranslations("brief")`; `SmartDiffGroup`
    opens itself when it holds the target file (also `docs`/`boilerplate`
    groups closed by default, EC-16); `FileCard` opens when it is the target
    (also over `AUTO_EXPAND_MAX_LINES`), marks itself highlighted, and after
    render scrolls the target line row into view (`scrollIntoView` with
    `scroll-margin-top: var(--pr-header-h, 0px)`), or the card header plus the
    `outsideNote` text it received when the line is not among the parsed
    new-file lines (AC-41); `CodeLine` accepts `highlighted` and renders a
    `data-target-line` attribute and highlight style.
  - Tests: extend `DiffTab/DiffTab.test.tsx` (renders with `prReview`, `shell`
    and `brief` messages; asserts the translated note reaches the card); new
    `components/diff-viewer/FileCard/FileCard.test.tsx` (renders with `shell`
    and `prReview` messages only and a literal `outsideNote` prop); extend
    `DiffTab/helpers.test.ts`. `scrollIntoView` is stubbed on
    `HTMLElement.prototype` in the test.
- Module: `client/src/components/diff-viewer`, `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab`
- Type: ui
- Skills to use: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/**`,
  `client/src/components/diff-viewer/DiffViewer/**`,
  `client/src/components/diff-viewer/SmartDiffGroup/**`,
  `client/src/components/diff-viewer/FileCard/**`,
  `client/src/components/diff-viewer/CodeLine/CodeLine.tsx`,
  `client/src/components/diff-viewer/CodeLine/styles.ts`
- Depends-on: T8
- Covers: AC-38, AC-41, AC-42
- Known gotchas: `components/` never imports from `app/` and never reads the
  `brief` namespace; route text arrives by prop, like the findings card slot
  (`client/INSIGHTS.md` 2026-11-29); sticky offsets use `--pr-header-h`;
  `pr_files` has no order, GitHub order is restored by `toViewerGroups`;
  `user-event` is not installed, use `fireEvent` (`client/INSIGHTS.md`
  2026-11-28); 150-line / complexity-15 Biome limits — put the scroll effect in
  `FileCard/hooks/useScrollToTarget.ts`.
- Risk: medium (scroll timing after groups open)
- UI states: target line shown (highlighted, in view), line outside the hunks
  (note, header in view), file not changed (nothing opens), no params (today's
  behaviour).
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint`, `pnpm test` green,
  with "file+line params → group and card open, row highlighted,
  scrollIntoView called" and "line outside → note" passing;
  `grep -rn "useTranslations(\"brief\")" client/src/components/diff-viewer`
  prints nothing.

#### T10 — PR Brief block on the Overview tab
- Action: New route-private components under
  `client/src/app/repos/[repoId]/pulls/[number]/_components/`, each a folder
  with `Name.tsx`, `Name.test.tsx`, `index.ts`, `styles.ts` as needed:
  - `VerdictBanner/` (existing, D-plan-7) — add one optional prop
    `actions?: ReactNode`, rendered at the end of the title row; no other
    change. Existing callers pass nothing, so their output is unchanged. Add
    one case to `VerdictBanner.test.tsx` ("actions slot: renders the passed
    node; absent → nothing extra"); every existing case stays as is and green.
  - `BriefBanner/` (new, thin wrapper) — renders `VerdictBanner` when the
    brief is ready **and** the PR has a completed review: `verdict`, `score`,
    `findingsCount`, `blockers` from the newest completed `kind: "review"`
    review across agents by `created_at` (from `usePrReviews`, the same
    findings/blocker rule the Agent runs tab uses, `RunHistory/helpers.ts`),
    `summary` = `brief.summary`, `costUsd` / `tokensIn` / `tokensOut` =
    the brief's `cost_usd` / `tokens_in` / `tokens_out` (AC-31), and
    `actions` = the refresh button (accessible name) plus the stale marker
    "Stale — generated for `<7-char sha>`" when `stale` (AC-25, AC-26).
    `BriefBanner` itself renders only the other states: none (label "PR Brief"
    + "Generate brief" button), generating (skeleton with `aria-busy`), ready
    without a completed review (summary + `RunCostBadge` cost line + the same
    actions; no verdict, no score, AC-30), and error (message by code + "not
    refreshed" note when an old brief is shown, AC-19). It does not import
    `VERDICT_META` or `CircularScore`. Pure pick `pickLatestReview` in
    `BriefBanner/helpers.ts` with `BriefBanner/helpers.test.ts`.
  - `RiskAreas/` — under the Intent card; each risk: severity-coloured kind
    icon, title, refs as `path[:start[-end]]` buttons; an expand button with
    `aria-expanded` toggles the explanation; empty list → `noRisks`.
  - `ReviewFocus/` — full width, count badge = `review_focus.length`, items
    `file:line — reason` as buttons in stored order; empty → "No focus items".
  - `BriefMissingInputs/` — one line per `missing` entry.
  - `OverviewTab/hooks/useBriefNavigation.ts` — for a path in the PR's changed
    files: one `setMany({ tab: "diff", file, line })` (line null → no `line`);
    otherwise returns "not in diff" so the item shows the inline message and the
    URL stays (AC-40). Changed paths come from the PR detail query the page
    already loads (same hook as `PrDetailView/hooks/usePrDetail.ts`, shared
    cache).
  - `OverviewTab.tsx` layout (AC-28): banner → row [Intent card + Risk areas
    below it | Blast radius card] → Review focus → missing lines → description.
    The cards keep their own empty states (AC-36). All text from `brief.json`
    (AC-37). Update `OverviewTab.test.tsx`.
- Module: `client/src/app/repos/[repoId]/pulls/[number]/_components`
- Type: ui
- Skills to use: react-best-practices, react-testing-library, frontend-architecture, next-best-practices
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/**`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner/VerdictBanner.tsx`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner/VerdictBanner.test.tsx`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner/styles.ts`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/BriefBanner/**` (new),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/RiskAreas/**` (new),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewFocus/**` (new),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/BriefMissingInputs/**` (new)
- Depends-on: T8
- Covers: AC-1, AC-2, AC-5, AC-19, AC-23, AC-25, AC-26, AC-28, AC-29, AC-30,
  AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40; NFR-6
- Known gotchas: costs only through `formatCost` / `RunCostBadge`, null ≠ 0
  (`client/INSIGHTS.md` 2026-11-21); no white text on a severity fill; model
  text rendered as plain text only (spec Untrusted inputs) — no markdown, no
  `dangerouslySetInnerHTML`; components ≤ 150 lines; `IntentCard` and
  `BlastRadiusCard` are not edited (spec Non-goals); tests mock child cards as
  `OverviewTab.test.tsx` does; `VerdictBanner` is also used on the Agent runs
  tab (`ReviewRunAccordion`), so the slot must be optional and its absence must
  change nothing there; `VerdictBanner` already has 9 props (`client/INSIGHTS.md`
  2026-11-28 notes it), `actions` is the one addition.
- Risk: medium (layout and many states)
- UI states: none, generating, ready, ready + stale, error without brief, error
  with previous brief, empty risks, empty focus, missing inputs, no review /
  with review, blast-only file click.
- Acceptance: in `client/`: `pnpm typecheck`, `pnpm lint`, `pnpm test` green,
  with every client test named in the AC coverage table passing, the existing
  `VerdictBanner.test.tsx` cases unchanged and green, and
  `grep -rnE "VERDICT_META|CircularScore" "client/src/app/repos/[repoId]/pulls/[number]/_components/BriefBanner"`
  printing nothing.

### Phase 4 — demo scenario and docs (parallel)

#### T11 — Demo scenario for the branch
- Action: Use the `demo-video` skill to draft `docs/demos/feat-l05-homework.md`:
  scenes for the empty block and Generate, the skeleton, the ready brief
  (banner with verdict/score/cost, Risk areas expand, Review focus count),
  a focus click landing on Files changed at the line, a blast-only file
  message, the stale marker after a new commit, and a missing-input line.
  Mark every data-changing step (Generate, refresh) as needing the user's
  approval. Draft only; recording happens later with the user, before
  `/pr-self-review` (the gate requires it for `client/src/**` changes).
- Module: `docs/demos`
- Type: e2e
- Skills to use: demo-video
- Owned paths: `docs/demos/feat-l05-homework.md` (new)
- Depends-on: T7, T9, T10
- Covers: AC-1, AC-5, AC-25, AC-28, AC-38, AC-40 (evidence for review)
- Known gotchas: never drive the live app from an implementer; the seed repo
  `acme/payments-api` may fail the GitHub access check, so pick a PR whose
  detail was opened (blast reads `pr_files`, `server/INSIGHTS.md` 2026-12-01).
- Risk: low
- Acceptance: the file exists with a scene list, the approved-steps markers and
  the expected result per scene; no app was opened.

#### T12 — Docs and insights
- Action: `server/README.md` — the two routes, codes and the log record;
  `server/AGENTS.md` — add `pr_brief` → `brief` to the table-ownership line
  (REC5); `client/docs/pr-review-screens.md` — the PR Brief block and the
  `tab=diff&file=&line=` deep link; append dated entries to `server/INSIGHTS.md`
  and `client/INSIGHTS.md` (engineering-insights skill, append-only) for what
  the implementers learned (D-plan-2 head-SHA rule, the 429 test path taken).
- Module: docs
- Type: backend
- Skills to use: engineering-insights, mermaid-diagram
- Owned paths: `server/README.md`, `server/AGENTS.md`, `client/docs/pr-review-screens.md`,
  `server/INSIGHTS.md`, `client/INSIGHTS.md`
- Depends-on: T7, T9, T10
- Covers: AC-20, AC-43 (documentation of contracts and log)
- Known gotchas: `CLAUDE.md` files are symlinks to `AGENTS.md`; edit
  `AGENTS.md`. INSIGHTS entries are never rewritten.
- Risk: low
- Acceptance: the files name `GET` / `POST /pulls/:id/brief` and `pr_brief`'s
  owner; `git diff --stat` shows only these five files for this task.

## Testing strategy
`/run-plan` records the baseline with these commands before the first task.
- `server/`: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` (unit) ·
  `pnpm exec vitest run .it.test` (integration, Docker; each file starts its own
  disposable Postgres, never the dev database).
- `client/`: `pnpm typecheck` · `pnpm lint` · `pnpm test`.
- `reviewer-core/`: not changed (only `wrapUntrusted` is used).
- A `server/src/vendor/shared` change also needs `pnpm typecheck` in `client/` (T1).
- Not run by agents: the running app. The UI is checked by the user through the
  `demo-video` scenario of T11, then `/pr-self-review`.

## Risks & mitigations
- R1 — in-memory in-flight and last-error state is lost on an API restart
  (EC-21) and is per process. Accepted by the spec (single instance); `tsx
  watch` restarts on every server save, so do not generate in the live app
  while editing server files (`server/INSIGHTS.md` 2026-11-27).
- R2 — files refreshed at generation can be newer than `pull_requests.head_sha`
  (D-plan-2): the brief is stored under the older SHA and shows stale once the
  list sync catches up. Safe direction (asks for a refresh, never hides
  staleness); written to INSIGHTS by T12.
- R3 — the 429 test may not be possible through `buildApp` (Q1); the fallback
  proves the configuration, not the plugin. T7 reports which path it took.
- R4 — `PrBrief` is replaced in place. Checked unused today; the MCP server and
  e2e do not read it. Any new consumer outside this plan would break; T1's
  typecheck in both packages catches it.
- R5 — scroll-to-line depends on the groups and card rendering first; the
  effect runs after open state settles and is tested with a stubbed
  `scrollIntoView`. The real feel is checked in the demo (T11).
- R6 — the specs input can be large; trimming drops specs first (NFR-1), and
  every count goes through the guarded tokenizer.
- R7 — prompt injection through PR text, issue text, spec text or file paths:
  every such text is in `wrapUntrusted`, model output is schema-validated,
  path-checked and rendered as plain text; the `security` skill is in T6, T7.

## Out of scope
- Automatic regeneration, history of briefs, multi-instance coordination
  (spec Non-goals).
- Changes to the Intent card, the Blast radius card, Prior PRs or Smart Diff
  grouping.
- Fixing octokit's linked-issue regex (matches any `#N`) — reused as is (Q2).
- An MCP `devdigest_*` tool for the brief.
- Recording the demo video (user step after T11).

## Cross-model review
Reviewer: Codex, model `gpt-6-astra` (OpenAI family; the plan was written by a
Claude model). Read-only and static: it read this plan and the code, and ran
nothing. It ran on 2026-12-06 **after** the implementation, not before the code
(`docs/plans/pr-brief/hw-requirements.md`, D8), so its findings changed the code
and not the task breakdown.

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | high | The input budget was not enforced when the never-trimmed inputs alone exceed it | Fixed: last-resort cut, re-count before the call, no call when still over |
| 2 | high | POST computed the stale flag against the head captured at start | Fixed: computed after the save; the binding to the stored head (D-plan-2) is kept by design |
| 3 | medium | Paths returned by the model were not compared in canonical form | Fixed |
| 4 | medium | The PR detail cache stayed stale after a generation, so navigation used old data | Fixed: the cache is refreshed after a generation |
| 5 | medium | A 429 or a network error was silent in the UI | Fixed: shown as a local error |
| 6 | medium | Spec reads in the shared clone-doc helper have no size bound | Deferred: a shared helper, handled in a separate fix |
| 7 | note | Submission steps were still open | Process only, no code change |
| 8 | medium | The model timeout started before the input was collected | Fixed: it starts right before the call |

## Red-flags check
- [x] Spec was ready (approved, no open [NEEDS CLARIFICATION]); no requirement added, dropped or reworded
- [x] No spec file created or edited
- [x] Execution mode chosen (or set by the user) with its reason, and the plan shaped for it
- [x] Every task has a `Covers:` line; every AC of the spec is covered by a task and a test
- [x] Dependencies form a DAG (no cycles): T1–T4 → T5 (T3), T6 (T1), T8 (T1) → T7 (T2, T4, T5, T6), T9 (T8), T10 (T8) → T11, T12 (T7, T9, T10)
- [x] Concurrent tasks have non-overlapping Owned paths
- [x] Each hotspot file (container: T5; modules/index: T7; mocks: none; shared + mirror: T1; i18n `brief.json`: T8) has one owner task
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts without an explicit callout (`PrBrief` replacement called out above)

Re-checked after the user's review (D-plan-7, D-plan-8, D-plan-9):
- Owned paths in Phase 3 stay disjoint: T7 server only; T9 `DiffTab/**` and
  `components/diff-viewer/{DiffViewer,SmartDiffGroup,FileCard,CodeLine}`; T10
  `OverviewTab/**`, `VerdictBanner/{VerdictBanner.tsx,VerdictBanner.test.tsx,styles.ts}`,
  `BriefBanner/**`, `RiskAreas/**`, `ReviewFocus/**`, `BriefMissingInputs/**`.
  No other task touches `VerdictBanner/`.
- `brief.json` keeps one owner (T8); its `lineOutsideNote` key is read only in
  `DiffTab` (route code), never in `components/diff-viewer`.
- DAG unchanged; no new dependency (T9 and T10 still depend only on T8).
- Every AC still maps to a task and a test; the AC-13, AC-25, AC-26, AC-29,
  AC-30, AC-31 and AC-41 rows were updated, and a VerdictBanner slot row added.
- No requirement changed: VerdictBanner reuse, `readCloneDocStrict` and the
  note-as-prop are how, not what.

Re-checked after main moved (PR #34: `d83e06b`, `ee27f26`; D-plan-10, D-plan-11):
- No owned paths, dependencies or hotspot owners change.
- The AC-18 and AC-20 rows gain tests. `reasoning_tokens` is an additive log
  field the user decided on; no acceptance criterion changes.
- Every `file:line` reference was re-checked against the current code; two
  moved (`intent/service.ts:162`, `onboarding/service.ts:71`) and were fixed.
