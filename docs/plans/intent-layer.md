# Intent Layer — Development Plan

## Overview

Before a review, DevDigest works out what a pull request is meant to do and
stores that per PR as an **Intent**: one summary sentence (`intent`), a list of
what is in scope (`in_scope`) and a list of what is out of scope
(`out_of_scope`). A separate call to a cheap flash-class model produces it
(default `openrouter` / `deepseek/deepseek-v4-flash`). The classifier gets the
PR title and description, linked GitHub issues or PRs, linked plan or spec files
from the repository, and the list of changed files with their hunk headers. It
never gets the changed lines.

The review prompt gets the stored intent as a structured `## Intent` section,
plus a trusted scope rule: no comments on things outside the PR's scope; a
serious problem outside the scope becomes one finding.

On the PR page's Overview tab an **Intent card** shows the summary, IN SCOPE and
OUT OF SCOPE, how confident the classifier is, and which sources it used or
could not reach. The user can check that the system understood the task before
reading the findings. A **Recompute** button re-runs the classifier after the PR
changes.

The server reads the stored intent and computes it on the first view of a PR.
The Recompute button always recomputes it. A review run uses the stored intent
or, when there is none, computes it once for the whole run. Staleness is not
tracked: an intent that does not exist yet is the only "stale" state (decided by
the user, as in the course video).

## Requirements

- R1: A classifier call to the `review_intent` feature model returns an `Intent`
  (`intent`, `in_scope[]`, `out_of_scope[]`). The default is `openrouter` /
  `deepseek/deepseek-v4-flash`. The user picks this model in Settings → Models,
  separately from each agent's review model.
- R2: The classifier input holds the PR title, the description (when present),
  the fetched linked sources, and the changed files, each with its
  `@@ -a,b +c,d @@` hunk headers. It holds **no** added or removed line.
- R3: Linked sources are taken from the PR description:
  - GitHub issue or PR references: `closes/fixes/resolves #N`, a plain `#N`,
    and full `https://github.com/<owner>/<repo>/(issues|pull)/<N>` URLs. They
    are fetched through the existing GitHub adapter.
  - Repository files: relative paths under `docs/`, `specs/`, `plans/` and
    `<package>/specs/`, read from the repo clone through `git.readFile`. A
    path with `..` or an absolute path is refused.

  The list is de-duplicated and capped by count and by total size. An
  external, non-GitHub URL is **not fetched**.
- R4: A source that could not be read (fetch failed, file missing, refused
  path, external URL, over the cap) is listed with status `unavailable` and a
  reason. The classifier is told that this context is missing, and nothing is
  made up in its place.
- R5: An empty PR description makes the classifier work from the title, file
  names and hunk headers, and the stored result has `confidence: 'low'`. The
  server sets the confidence by a deterministic rule, not the model.
  Unavailable sources also lower it.
- R6: The intent is stored per PR in `pr_intent`, together with its
  confidence and source list. `GET /pulls/:id/intent` returns the stored
  intent, or computes and stores it when there is none.
  `POST /pulls/:id/intent/recompute` always recomputes and overwrites it.
  Both routes are workspace-scoped (another workspace's PR is a 404), and the
  POST is rate-limited to 10/min.
- R7: A review run loads the stored intent, or computes it once before the
  agent loop, and passes it to every agent's `reviewPullRequest`. When the
  intent cannot be had (no key, model error), the run continues without it and
  logs why.
- R8: `assemblePrompt` renders the intent as a `## Intent` section (wrapped as
  untrusted, between "Callers of changed symbols" and "Diff to review"). It
  appends a trusted scope rule to the system message only when an intent is
  present. With no intent, the prompt is byte-identical to today's. The run
  trace's `PromptAssembly` records the rendered intent.
- R9: An Intent card on the Overview tab shows the summary (in curly quotes,
  italic), IN SCOPE and OUT OF SCOPE in two columns, a low-confidence marker,
  the source list with unavailable ones marked, a Recompute button with a
  loading state, and its own loading and error states. It is visible even when
  the PR has no description. All of its text comes from `messages/en/prReview.json`.
- R10: Observability. Each classification logs the provider and model, the
  sources (kind, reference, status, size in bytes; never their contents), the
  confidence, a token estimate of the classifier input, the token estimate of
  the full diff the classifier did not get (the saving), the tokens the model
  billed, the cost and the duration. On the review path these go to the run's
  Live Log as counts and names. No secret, PR body or diff text is logged.
- R11: Every existing check of `server/`, `client/` and `reviewer-core/`
  stays green, `pnpm lint:arch` included. New tests are deferred (lab step 8),
  but they are planned (T12).

## Affected modules & contracts

- `server/src/vendor/shared` and its mirror `client/src/vendor/shared`: new
  intent report types, one optional field on the trace contract, and the
  default of one feature model.
- `client/src/lib/feature-models.ts`: the client's hand-kept runtime copy of
  the feature-model registry. Same default change.
- `server/src/db/schema/reviews.ts`: one nullable column on `pr_intent`. The
  user runs `pnpm db:generate`.
- `server/src/modules/reviews/`: the intent read and write in the repository
  (the table's owner), the run executor's injection.
- `server/src/modules/intent/` (new module): classifier, sources resolver,
  service, routes.
- `server/src/modules/_shared/diff-loader.ts` (moved from `reviews/`), so the
  `intent` and `reviews` modules both load a PR diff without importing each
  other.
- `server/src/platform/container.ts`, `server/src/modules/index.ts`: wiring
  (hotspots, one owner task).
- `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`: the
  `## Intent` section and the scope rule.
- `client/src/lib/hooks/intent.ts` (new); the PR page's Overview tab and a new
  `IntentCard`; `client/messages/en/prReview.json`.

Contracts. Every edit to an existing file is **additive**. None removes or
renames a field.

- **New** in `contracts/brief.ts` (next to `Intent`): `IntentConfidence =
  z.enum(['high','low'])`, `IntentSourceKind = z.enum(['github_issue','repo_file','external_url'])`,
  `IntentSourceStatus = z.enum(['used','unavailable'])`, `IntentSource = z.object({ kind, ref, status, reason: z.string().nullable(), bytes: z.number().int().nullable() })`,
  `IntentContext = z.object({ confidence: IntentConfidence, sources: z.array(IntentSource) })`.
  `Intent` itself is **not changed**: it stays the classifier's structured
  output schema, and OpenRouter's strict JSON schema needs every field required.
- **New** in `contracts/review-api.ts`: `PrIntentReport = PrIntentRecord.extend({ confidence: IntentConfidence, sources: z.array(IntentSource) })`,
  the response of both intent routes. `PrIntentRecord` is not changed.
- **Changed (callout)**: `contracts/trace.ts` `PromptAssembly` gets
  `intent: z.string().nullish()`. It is optional, so old trace documents still
  parse. No client code reads `PromptAssembly` slots by name today
  (`grep pr_description client/src` finds only the vendor copy).
- **Changed (callout)**: `contracts/platform.ts` `FEATURE_MODELS` entry
  `review_intent`: `openai`/`gpt-4.1` → `openrouter`/`deepseek/deepseek-v4-flash`.
  This changes behaviour, not shape: a workspace with no override switches
  provider. No test asserts the `review_intent` default (checked:
  `grep -rn review_intent server/test` finds nothing;
  `server/test/settings-models.it.test.ts:56` asserts `risk_brief`). The
  same change goes into `client/src/lib/feature-models.ts:21-27`.

## Architecture changes

Rings follow `server/AGENTS.md` "Dependency direction".

- `server/src/vendor/shared/contracts/{brief,review-api,trace,platform}.ts` and
  the client mirror. **Domain.** The contracts above.
- `server/src/db/schema/reviews.ts`. **Infrastructure.** `pr_intent.context
  jsonb` is nullable and typed `$type<IntentContext>()`. A row written before
  this change reads as `confidence: 'low', sources: []`. Generated migration,
  run by the user.
- `server/src/modules/reviews/repository/pull.repo.ts`, `repository.ts`.
  **Infrastructure.** `upsertIntent(prId, intent, context)` and
  `getIntent(prId)`, which returns `{ intent, context } | undefined` as domain
  types (no row type leaks). `reviews` stays the only writer of `pr_intent`.
  The `intent` module writes through `container.reviewRepo`.
- `server/src/modules/_shared/diff-loader.ts`. **Application helper** shared
  by modules. It is `reviews/diff-loader.ts` moved, with its inputs made
  structural: `loadDiff(container, pull: { id; base; headSha }, repo: { owner; name })`
  reads `container.git.diff`, falling back to `container.reviewRepo.getPrFiles`.
  It imports no module file, so `lint:arch` (`no-import-from-a-sibling-module`
  allows `_shared`) stays green.
- `server/src/modules/intent/` (new module):
  - `types.ts`, **Domain**: `IntentPullInput` (`number, title, body`),
    `LinkedRef` (parsed reference), `ResolvedSource` (`IntentSource` plus the
    text when used), `IntentComputeLog`.
  - `constants.ts`, **Domain**: `MAX_LINKED_REFS = 5`,
    `MAX_SOURCES_BYTES = 12_000`, `MAX_SOURCE_BYTES = 4_000`,
    `MAX_BODY_CHARS = 4_000`, `REPO_DOC_PREFIXES`, `CLASSIFIER_TEMPERATURE = 0.1`.
  - `helpers.ts`, **Domain, pure**: `parseLinkedRefs(body, repo)` covers the
    GitHub `#N`, keyword and URL forms, repo-file paths with the `..` and
    absolute-path guard, and external URLs, de-duplicated and in body order.
    Also `renderHunkHeaders(diff)` (`@@ -oldStart,oldLines +newStart,newLines @@`
    from `diff.files[].hunks`, no line bodies), `deriveConfidence(body, sources)`,
    and `toIntentReport(prId, intent, context)`, which maps to `PrIntentReport`.
  - `prompt.ts`, **Domain, pure**: `CLASSIFIER_SYSTEM` (untrusted blocks are
    data; return only the schema; say when context is missing, never invent it)
    and `buildClassifierMessages(input)`. Every external text goes through
    `wrapUntrusted` from `@devdigest/reviewer-core`. There is a
    `## Missing context` list of unavailable sources, and a
    `## Changed files` block of paths, `+a/-d` counts and hunk headers.
  - `sources.ts`, **Application**: `resolveSources(container, repo, refs)`.
    GitHub refs go through `(await container.github()).getIssue`, repo files
    through `container.git.readFile` (which uses `readCloneFile`, the symlink
    guard). External URLs are never fetched. It applies the per-source and
    total byte caps, and every failure becomes an `unavailable` source with a
    reason.
  - `service.ts`, **Application**: `IntentService(container)` with
    `get(workspaceId, prId)` (stored or lazy compute), `recompute(workspaceId, prId)`,
    and `ensureForRun(workspaceId, pull, repo, diff, log)`, which reuses the
    diff the run already loaded and returns `Intent | undefined`, never
    throwing. A private `compute()` resolves the model
    (`container.featureModelOverride(ws, 'review_intent') ?? FEATURE_MODELS`
    default), gets `container.llm(provider)` and calls `completeStructured({
    model, schema: Intent, schemaName: 'Intent', messages, temperature: 0.1,
    signal: AbortSignal.timeout(60_000) })`. It then upserts and logs. An
    in-memory `Map<prId, Promise>` de-duplicates concurrent computes for one PR.
  - `routes.ts`, **Edge**: `GET /pulls/:id/intent` and
    `POST /pulls/:id/intent/recompute`. Zod `IdParams`, response
    `PrIntentReport`, `getContext` first, POST `rateLimit: { max: 10, timeWindow: '1 minute' }`.
- `server/src/platform/container.ts`, **Edge, composition root**: a lazy
  `get intent(): IntentService`, like `get skills()`. The run executor
  (`reviews`) calls the `intent` module through it, as `server/INSIGHTS.md`
  2026-11-28 requires.
- `server/src/modules/index.ts`, **Edge**: `intent` entry.
- `server/src/modules/reviews/run-executor.ts`, **Application**: after "Diff
  ready", it calls `container.intent.ensureForRun(...)` once and passes the
  `intent` into every `reviewPullRequest` call.
- `reviewer-core/src/prompt.ts`, **Domain (pure engine)**: `PromptParts.intent?: Intent`.
  `renderIntent(intent)` gives a plain-text summary plus bullet lists.
  `## Intent` goes between "Callers of changed symbols" and "Diff to review".
  `SCOPE_RULE` is appended to the system message only when the intent is
  present (the same pattern as `SKILL_RULE`, `reviewer-core/INSIGHTS.md`
  2026-11-27), and `assembly.intent` is recorded. `reviewer-core/src/review/run.ts`
  gets `ReviewInput.intent?: Intent`, threaded through `promptParts` (so every
  map-reduce chunk gets it).
- Client. `src/lib/hooks/intent.ts` (`intentKeys`, `useIntent(prId)`,
  `useRecomputeIntent(prId)`). The new route-private component
  `_components/IntentCard/{IntentCard.tsx,index.ts,styles.ts}`.
  `OverviewTab` takes `prId` and renders `<IntentCard prId>` above the
  description. The description part still renders nothing when the body is
  empty, but the tab no longer returns `null`. All of these are Client
  Components, as today.

```mermaid
sequenceDiagram
  participant UI as IntentCard (client)
  participant R as intent/routes.ts
  participant S as IntentService
  participant Repo as container.reviewRepo
  participant Src as sources.ts
  participant GH as GitHub / git clone
  participant LLM as review_intent model
  participant X as run-executor
  participant Core as reviewer-core

  UI->>R: GET /pulls/:id/intent
  R->>S: get(ws, prId)
  S->>Repo: getPull (workspace-scoped) + getIntent
  alt stored
    Repo-->>S: intent + context
  else absent (lazy)
    S->>S: loadDiff (_shared) -> hunk headers only
    S->>Src: parseLinkedRefs(body) -> resolveSources
    Src->>GH: getIssue / git.readFile (external URL: not fetched)
    GH-->>Src: text or failure -> used / unavailable
    S->>LLM: completeStructured(Intent, wrapped inputs, missing-context list)
    LLM-->>S: Intent + tokens + cost
    S->>Repo: upsertIntent(intent, {confidence, sources})
    S->>S: log model, sources, token estimate, savings
  end
  S-->>UI: PrIntentReport
  Note over UI,R: Recompute = POST /pulls/:id/intent/recompute (always computes)
  X->>S: ensureForRun(ws, pull, repo, diff) once per run
  S-->>X: Intent or undefined (best-effort)
  X->>Core: reviewPullRequest({... intent}) per agent
  Core->>Core: assemblePrompt: ## Intent before diff + SCOPE_RULE
```

The diagram shows the two ways in: the Overview card (lazy GET, or Recompute)
and the review run, which reuses the stored intent or computes it once. Only
the classifier call sees the linked sources; the review model sees the stored
structured intent.

## Phased tasks

### Phase 1 — Contracts (sequential, first)

#### T1 — Shared contracts, mirror and feature-model default
- Action: In `server/src/vendor/shared/contracts/brief.ts`, add
  `IntentConfidence`, `IntentSourceKind`, `IntentSourceStatus`, `IntentSource`
  and `IntentContext` after `Intent`, each schema with a same-named inferred
  type. In `review-api.ts`, add `PrIntentReport`. In `trace.ts`, add
  `intent: z.string().nullish()` to `PromptAssembly`, with a doc comment. In
  `platform.ts`, set `review_intent` to `defaultProvider: 'openrouter'` and
  `defaultModel: 'deepseek/deepseek-v4-flash'`. Copy only these four files
  into `client/src/vendor/shared/contracts/`, then make the same default
  change in `client/src/lib/feature-models.ts`. The barrel `vendor/shared/index.ts` already does
  `export *` from these files (`index.ts:18-21`), so it needs no edit. Leave
  the other files alone. Do not touch `eval-ci.ts` or `productionize.ts`: their drift is
  baseline.
- Module: shared contracts (server + client mirror)
- Type: backend
- Skills to use: zod, typescript-expert, onion-architecture
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `server/src/vendor/shared/contracts/review-api.ts`, `server/src/vendor/shared/contracts/trace.ts`, `server/src/vendor/shared/contracts/platform.ts`, and the same four paths under `client/src/vendor/shared/`, `client/src/lib/feature-models.ts`
- Depends-on: none
- Known gotchas: the server copy is the source of truth; mirror it right after
  (root `AGENTS.md` Gotchas). There are three places for the feature-model
  default (`platform.ts` twice plus `client/src/lib/feature-models.ts`).
  `Intent` must keep all fields required (strict JSON schema on OpenRouter).
- Risk: medium (shared contract edits ripple to all three packages)
- Acceptance: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`
  and the same for `review-api.ts`, `trace.ts` and `platform.ts` print
  nothing. `cd server && pnpm typecheck` exits 0. `cd client && pnpm typecheck`
  exits 0. `cd reviewer-core && npm run typecheck` exits 0.
  `grep -n "deepseek/deepseek-v4-flash" client/src/lib/feature-models.ts`
  shows the `review_intent` entry.

### Phase 2 — Independent building blocks (parallel: T2, T3, T4, T5, T8)

#### T2 — `pr_intent.context` column and repository read/write
- Action: In `server/src/db/schema/reviews.ts`, add
  `context: jsonb('context').$type<IntentContext>()` (nullable, no default) to
  `prIntent`. In `server/src/modules/reviews/repository/pull.repo.ts`, change
  `upsertIntent(db, prId, intent, context)` to write and overwrite `context`,
  and `getIntent` to return `{ intent: Intent; context: IntentContext } | undefined`.
  A null `context` maps to `{ confidence: 'low', sources: [] }`. Update the
  two wrappers in `server/src/modules/reviews/repository.ts` (they have no
  callers today). Then ask the user to run `cd server && pnpm db:generate`.
  The agent does not run it, and does not write or edit any migration by hand.
- Module: server / reviews (owner of `pr_intent`)
- Type: backend
- Skills to use: drizzle-orm-patterns, postgresql-table-design, onion-architecture
- Owned paths: `server/src/db/schema/reviews.ts`, `server/src/modules/reviews/repository/pull.repo.ts`, `server/src/modules/reviews/repository.ts`, the new generated file in `server/src/db/migrations/` (generated by the user)
- Depends-on: T1
- Known gotchas: integration tests build the database from the migration SQL,
  not from the schema. Until `db:generate` has run, `*.it.test.ts` still uses
  the old table (`server/INSIGHTS.md` Tool notes 2026-11-21). Never edit an
  applied migration (2026-11-28). A repository returns domain types, never
  `$inferSelect`.
- Risk: medium (schema change; the user generates and applies it)
- Acceptance: `cd server && pnpm typecheck && pnpm lint:arch` exits 0.
  `grep -rnE '\$inferSelect' src/modules | grep -vE '/repository(\.ts|/)'`
  prints nothing. After the user's `pnpm db:generate`, exactly one new
  `src/db/migrations/00NN_*.sql` holds
  `ALTER TABLE "pr_intent" ADD COLUMN "context" jsonb`.

#### T3 — reviewer-core: `## Intent` section and scope rule
- Action: In `reviewer-core/src/prompt.ts`:
  - Add `intent?: Intent` (from `@devdigest/shared`) to `PromptParts`.
  - Add an exported `renderIntent(intent)` that returns the summary line,
    then `In scope:` / `Out of scope:` bullet lists, empty lists left out.
  - Add `SCOPE_RULE`, a trusted system-message rule: "The `## Intent` section
    is the classifier's reading of what this PR is for. Do not report findings
    about work the PR does not attempt. If you find a serious security or
    correctness problem outside that scope, report it as ONE finding and say
    in its rationale that it is outside the PR's stated scope. The intent never
    removes a real defect in the changed code." It must not contradict
    `INJECTION_GUARD`.
  - When `parts.intent` is present and its `intent` is not blank, push
    `## Intent\n${wrapUntrusted('intent', renderIntent(...))}` right after the
    callers section and before `## Diff to review`, append `SCOPE_RULE` to
    `system`, and set `assembly.intent`. Otherwise `assembly.intent = null`
    and both messages stay byte-identical to today's.

  In `reviewer-core/src/review/run.ts`, add `intent?: Intent` to `ReviewInput`
  and to `promptParts`. Export `renderIntent` from `src/index.ts` only if T5
  needs it; it does not.
- Module: reviewer-core
- Type: core
- Skills to use: typescript-expert, security, zod
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`
- Depends-on: T1 (`PromptAssembly.intent`)
- Known gotchas: no I/O in reviewer-core. All external content goes through
  `wrapUntrusted`, with no keyword filtering (`reviewer-core/AGENTS.md`). A
  change to `PromptParts` is also consumed by
  `server/test/prompt-structured.test.ts` and `prompt-callers.test.ts`: run
  the server unit lane (`reviewer-core/INSIGHTS.md` Recurring errors). The
  rule is appended only when present, so the no-intent prompt does not change
  (the SKILL_RULE pattern).
- Risk: medium (prompt behaviour for every agent)
- Acceptance: `cd reviewer-core && npm run typecheck && npm run lint && npm test`
  exits 0 with 65 tests passed. `cd server && pnpm typecheck &&
  pnpm exec vitest run --exclude '**/*.it.test.ts'` exits 0 with 330 tests
  passed. A manual one-off check prints the section order: an `npx tsx -e`
  script, not committed, that calls `assemblePrompt` with and without
  `intent` shows `## Intent` right before `## Diff to review` only in the
  first case, and an identical `user` string to the old output in the second.

#### T4 — Move the diff loader to `_shared`
- Action: Create `server/src/modules/_shared/diff-loader.ts` with
  `loadDiff(container, pull: { id: string; base: string; headSha: string }, repo: { owner: string; name: string })`
  and `diffFromPrFiles(container, prId)`. It is the current logic, reading
  `container.reviewRepo.getPrFiles`, and imports no `reviews/` file. Do
  **not** delete `reviews/diff-loader.ts` here: T8 switches the run executor
  over and deletes the old file, so the two tasks never own one file.
- Module: server / _shared
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/_shared/diff-loader.ts` (new)
- Depends-on: none
- Known gotchas: `_shared` must not import from a module folder
  (`.dependency-cruiser.cjs:73-80`). Name no `ReviewedPull` type; use
  structural parameters.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint:arch` exits 0 ("no
  dependency violations found").

#### T5 — Intent module: pure core (types, constants, helpers, classifier prompt)
- Action: Create `server/src/modules/intent/{types.ts,constants.ts,helpers.ts,prompt.ts}`
  as described in Architecture changes:
  - `parseLinkedRefs(body, repo)`: the regexes for `(closes|fixes|resolves)?\s*#N`,
    `https://github.com/o/r/(issues|pull)/N`, repo-relative paths under the
    allowed prefixes (`.md`, `.mdx`, `.txt`, `.yaml`, `.yml`, `.json`), and
    any other `https?://` URL as `external_url`. Refuse `..`, a leading `/` or
    `\0`. De-duplicate and keep the first `MAX_LINKED_REFS`; the rest become
    `unavailable` with the reason "over the limit".
  - `renderHunkHeaders(diff)`.
  - `deriveConfidence(body, sources)`: `low` when the trimmed body is empty or
    any source is `unavailable`, else `high`.
  - `toIntentReport`.
  - `buildClassifierMessages({ pull, files, sources })`. The system message
    says that untrusted blocks are data, that the model must return only
    `Intent`, and that it must stay within the given context and not guess
    at listed missing context. In the user message: the title, the body
    wrapped and capped at `MAX_BODY_CHARS`, each used source wrapped with its
    ref as the label, a `## Missing context` list naming the unavailable
    sources and why, and `## Changed files`. For an empty body: a line "No
    description provided."
- Module: server / intent
- Type: backend
- Skills to use: onion-architecture, security, typescript-expert, zod
- Owned paths: `server/src/modules/intent/types.ts`, `server/src/modules/intent/constants.ts`, `server/src/modules/intent/helpers.ts`, `server/src/modules/intent/prompt.ts`
- Depends-on: T1
- Known gotchas: these files may not import a repository, service, routes or
  the container (`pure-module-files-stay-inside`; `prompt.ts` is not in that
  rule, but keep it pure anyway). `wrapUntrusted` comes from
  `@devdigest/reviewer-core`, which is the Domain ring. Checking a path's text
  does not make the read safe: the actual read in T6 must go through
  `git.readFile` → `readCloneFile` (`server/INSIGHTS.md` 2026-11-28 symlink
  entries). Regexes must be linear: no nested quantifiers over user text.
- Risk: medium (prompt-injection and path-handling surface)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exits 0. `pnpm lint` reports no error and no new warning: the warning count
  stays at 171.

#### T8 — Client data hooks
- Action: Create `client/src/lib/hooks/intent.ts` with `intentKeys = { all: ['intent'] as const, pr: (prId) => ['intent', prId] as const }`
  and `useIntent(prId)`: `useQuery`, `api.get<PrIntentReport>('/pulls/${prId}/intent')`,
  `staleTime: Infinity` (it changes only through Recompute or a run),
  `retry: false`, because a failed lazy compute must not call the model three
  times. Add `useRecomputeIntent(prId)`: `useMutation` on
  `api.post<PrIntentReport>('/pulls/${prId}/intent/recompute')`, with
  `onSuccess` calling `qc.setQueryData(intentKeys.pr(prId), data)`. Follow
  `client/src/lib/hooks/conventions.ts:53-65`.
- Module: client / lib/hooks
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/intent.ts`
- Depends-on: T1
- Known gotchas: query keys are built only by the key factory
  (`client/INSIGHTS.md` 2026-11-27). The `MutationCache` already toasts
  mutation errors, so a per-call error toast would show two
  (`client/INSIGHTS.md` 2026-11-28).
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint` exits 0 with no new
  error.

### Phase 3 — Intent use case (sequential after Phase 2)

#### T6 — Intent sources, service and routes
- Action: Create `server/src/modules/intent/sources.ts` (`resolveSources`) and
  `service.ts` (`IntentService`) as described in Architecture changes.
  Service details:
  - Every entry point first resolves `container.reviewRepo.getPull(workspaceId, prId)`
    and throws `NotFoundError` when it returns nothing.
  - The model is `featureModelOverride ?? registry default`. The service may
    not import `resolveFeatureModel` from `settings`.
  - `compute()` loads the diff via `_shared/diff-loader`, or uses the one it
    is given. It counts `fullDiffTokens = container.tokenizer.count(diff.raw)`,
    `inputTokens = tokenizer.count(system + user)` and
    `savedTokens`/`savedPct`.
  - It calls the model with `AbortSignal.timeout(60_000)`, upserts through
    `container.reviewRepo.upsertIntent(prId, data, { confidence, sources })`,
    and logs one structured line, `intent: classified`, with `{ prId,
    provider, model, sources: [{kind, ref, status, reason, bytes}],
    confidence, inputTokens, fullDiffTokens, savedTokens, savedPct,
    tokensIn, tokensOut, costUsd, durationMs }`, through the logger it is
    given (request logger or `RunLogger`).
  - `ensureForRun` catches every error, logs `runLog.info('Intent unavailable — <reason>')`
    and returns `undefined`.
  - The in-flight `Map` is keyed by `prId` and cleared in `finally`.

  Create `routes.ts` with the two routes (Zod params and response, `getContext`
  first, rate limit on the POST) and pass `req.log` as the logger.
- Module: server / intent
- Type: backend
- Skills to use: fastify-best-practices, onion-architecture, zod, security, typescript-expert
- Owned paths: `server/src/modules/intent/sources.ts`, `server/src/modules/intent/service.ts`, `server/src/modules/intent/routes.ts`
- Depends-on: T2, T4, T5
- Known gotchas:
  - `container.llm(provider)` throws `ConfigError` (500, `config_error`)
    without a key (`container.ts:276-289`). The GET returns that error and
    the card shows it.
  - OpenRouter ignores `timeoutMs`; use `signal` (`reviewer-core/INSIGHTS.md`
    2026-11-29).
  - Store `?? null` for an unknown cost, never `||` (`server/INSIGHTS.md`
    Codebase Patterns 2026-11-21).
  - The clone is at the default branch, so a spec added by the PR itself is
    "not in clone": mark it `unavailable`.
  - `getIssue` on a PR number works through the issues endpoint.
  - A cross-repo github.com URL is fetched with that URL's owner and repo,
    best-effort.
  - Never log source text, the body or the diff.
  - A response built inside `try` must not carry the in-flight state that
    `finally` clears (2026-11-28).
- Risk: high (LLM cost on a GET, external I/O, the logging privacy rule)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exits 0, and `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes
  330/330. `grep -nE "body|diff\.raw|text" src/modules/intent/service.ts`
  shows no log call that passes source text, body or diff.

#### T7 — Wiring: container getter and module registry
- Action: In `server/src/platform/container.ts`, add `private _intent?: IntentService`
  and a `get intent(): IntentService` that builds `new IntentService(this)`
  lazily, the same way as `get skills()` (`container.ts:161-164`). In
  `server/src/modules/index.ts`, import `intent` from `./intent/routes.js` and
  add it to `modules`.
- Module: server / platform + modules registry (hotspots)
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices
- Owned paths: `server/src/platform/container.ts`, `server/src/modules/index.ts`
- Depends-on: T6
- Known gotchas: test container literals (`indexer-pipeline.test.ts:132`,
  `agents-versions.it.test.ts:167`) lack new getters. The run executor's
  `ensureForRun` call runs only inside a review run, so add nothing to those
  literals unless a test fails (`server/INSIGHTS.md` 2026-11-27).
  `routes-smoke.test.ts` builds the full app, which registers the new plugin.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint:arch` exits 0, and
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes 330/330
  (`routes-smoke` included).

### Phase 4 — Consumers (parallel: T9, T10)

#### T9 — Run executor: intent once per run
- Action: In `server/src/modules/reviews/run-executor.ts`, import `loadDiff`
  from `../_shared/diff-loader.js` and call it with `(this.container, pull, repo)`.
  Delete `server/src/modules/reviews/diff-loader.ts`; it has no other importer
  (`grep -rn diff-loader server/src server/test` shows only `run-executor.ts:15`).
  After the "Diff ready" log line, run
  `const intent = await this.container.intent.ensureForRun(workspaceId, pull, repo, diff, runLog)`
  once. Thread `intent` into `runOneAgent` and add `...(intent ? { intent } : {})`
  to the `reviewPullRequest` call (next to `prDescription`). When
  `ensureForRun` computed the intent, the Live Log gets one line from it:
  `Intent ready (<provider>/<model>, confidence <c>, <n> source(s), <k> unavailable)`,
  or `Intent loaded from cache`. Only counts and names go into that line.
- Module: server / reviews
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/diff-loader.ts` (delete)
- Depends-on: T3, T4, T7
- Known gotchas: pre-work failure must not fail the runs: `ensureForRun`
  never throws. The intent call adds one model call before the first agent
  starts, so the Live Log should name it. Do not edit server files while a
  review runs in the dev app, because `tsx watch` restarts it and the reaper
  fails the run (`server/INSIGHTS.md` 2026-11-27).
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exits 0, and `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes
  330/330. `pnpm exec vitest run .it.test` (Docker, the user's choice to run)
  is green, `reviews.it.test.ts` included. Those tests use mock LLMs: the
  intent call on the mock either returns a parsed `Intent` or fails
  best-effort, and in both cases the run status stays `done`.

#### T10 — Intent card on the Overview tab
- Action: Create `client/src/app/repos/[repoId]/pulls/[number]/_components/IntentCard/{IntentCard.tsx,index.ts,styles.ts}`.
  `IntentCard({ prId })` calls `useIntent` and `useRecomputeIntent`:
  - Loading: `Skeleton`. Error: `ErrorState` with a retry that refetches.
  - A heading row: `SectionLabel icon="Target"` with `t("intent.title")`, a
    low-confidence badge when `confidence === 'low'`, and
    `Button loading={recompute.isPending}` with the `RefreshCw` icon, labelled
    `t("intent.recompute")`.
  - The summary as an italic quote, with the curly quotes added by the code.
  - A two-column grid: IN SCOPE (`Check`, `var(--ok)`) and OUT OF SCOPE (`X`,
    `var(--text-muted)`), uppercase 11px/700 headings, 12.5px items with a
    "·" dot, and `t("intent.none")` for an empty list.
  - A "Sources" line listing each source's ref, with unavailable ones muted
    and their reason in a `title` tooltip.

  Change `OverviewTab` to take `prId` and render `<IntentCard prId={prId} />`
  first, then the description section only when `prBody` is present (no
  early `return null`). In `PrDetailView.tsx:80`, pass `prId`. Add the
  `intent.*` keys to `client/messages/en/prReview.json`: `title`, `inScope`,
  `outOfScope`, `none`, `recompute`, `lowConfidence`, `lowConfidenceHint`,
  `sources`, `sourceUnavailable`, `error`, `retry`.
- Module: client / PR detail route
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices, react-testing-library (for T12 later), typescript-expert
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/IntentCard/**` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/styles.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx`, `client/messages/en/prReview.json`
- Depends-on: T8
- Known gotchas:
  - Biome caps a function at 150 lines and cognitive complexity 15, and it
    under-counts JSX, so measure the real span (`client/INSIGHTS.md`
    2026-11-28). Split the scope columns and the sources line into
    `IntentScopeList` / `IntentSources` inside the `IntentCard` folder if
    needed.
  - Import UI from the `@devdigest/ui` barrel only.
  - A tab reads its own data through hooks (`client/INSIGHTS.md` 2026-11-27).
  - Use named React imports.
  - React escapes text, so do not use `dangerouslySetInnerHTML` for model
    output.
- Risk: medium (first lazy GET triggers a paid model call on page view)
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0,
  with 73 files and 512 tests passing and no new lint error.
  `grep -rn "\"intent\"" client/messages/en/prReview.json` shows the new
  block. The view in the running app is checked by the user (the agent does
  not open `:3000`): the card renders on Overview for a PR with and without a
  description, and Recompute shows the loading state.

### Phase 5 — Docs and deferred tests (sequential, last)

#### T11 — Documentation and insights
- Action:
  - `server/README.md`: add an `intent` node with
    `/pulls/:id/intent · /pulls/:id/intent/recompute` to the module diagram
    (`README.md:68-72`), and mention the POST rate cap next to `/pulls/:id/review`
    (`:55`).
  - `reviewer-core/README.md`: add `## Intent` to the prompt-section list and
    describe `SCOPE_RULE`.
  - Append dated entries to `server/INSIGHTS.md`, `reviewer-core/INSIGHTS.md`
    and `client/INSIGHTS.md` for what was learned (engineering-insights,
    append-only).
  - Add `server/specs/006-intent-layer.md` only if the user asks for a spec
    beside this plan.
- Module: docs
- Type: backend
- Skills to use: engineering-insights, mermaid-diagram
- Owned paths: `server/README.md`, `reviewer-core/README.md`, `server/INSIGHTS.md`, `reviewer-core/INSIGHTS.md`, `client/INSIGHTS.md`
- Depends-on: T9, T10
- Known gotchas: never rewrite an insights entry; use an anchored `Edit`, not
  `Write`.
- Risk: low
- Acceptance: `grep -n "intent/recompute" server/README.md` and
  `grep -n "## Intent" reviewer-core/README.md` each print at least one line.

#### T12 — Tests (DEFERRED: lab step 8 says no new tests in this iteration)
- Action (for the next iteration):
  - `server/test/intent-helpers.test.ts`: `parseLinkedRefs` covers each
    reference form, `..` and absolute paths refused, the external URL kept as
    unavailable, de-duplication, the cap. Also `renderHunkHeaders` emits no
    `+` or `-` body line, and `deriveConfidence`.
  - `server/test/intent-prompt.test.ts`: the user message holds no diff line
    body; the empty body says "No description provided"; missing context is
    listed.
  - `reviewer-core/test/prompt.test.ts`: `## Intent` comes right before
    `## Diff to review`; the prompt without intent is byte-identical; the
    `SCOPE_RULE` is present only with an intent.
  - `server/test/intent.it.test.ts`: lazy GET computes once and the second
    GET makes no model call; POST recomputes; another workspace's PR returns
    404; a run with a failing intent model still ends `done`.
  - `client/.../IntentCard/IntentCard.test.tsx`: renders scope and sources,
    the low-confidence badge, and Recompute updates the card.
- Module: server, reviewer-core, client tests
- Type: backend | core | ui
- Skills to use: react-testing-library, fastify-best-practices, typescript-expert
- Owned paths: the test files above
- Depends-on: T9, T10
- Known gotchas: a database test is `*.it.test.ts`; fixture names must not
  collide with seed data (`server/INSIGHTS.md` Recurring 2026-11-27).
- Risk: low
- Acceptance: deferred. When done, each named test exists and passes in its
  package's test command.

## Baseline

Run on 2026-11-29 on `feat/l03-lab`. The branch is at `44cd71a`, with an
uncommitted `// @ts-ignore` in `server/vitest.config.ts` that is not part of
this plan.

| Package | Command | Result |
|---|---|---|
| server | `pnpm typecheck` | exit 0 |
| server | `pnpm lint` | exit 0, "Found 171 warnings. Found 2 infos." |
| server | `pnpm lint:arch` | "no dependency violations found (189 modules, 494 dependencies cruised)" |
| server | `pnpm exec vitest run --exclude '**/*.it.test.ts'` | "Test Files 32 passed (32) / Tests 330 passed (330)" |
| client | `pnpm typecheck` | exit 0 |
| client | `pnpm lint` | exit 0, "Found 129 warnings. Found 12 infos." |
| client | `pnpm test` | "Test Files 73 passed (73) / Tests 512 passed (512)". A recharts width(0) warning is printed; it is baseline. |
| reviewer-core | `npm run typecheck` | exit 0 |
| reviewer-core | `npm run lint` | exit 0, "Found 6 warnings." |
| reviewer-core | `npm test` | "Test Files 4 passed (4) / Tests 65 passed (65)" |

The integration lane (`pnpm exec vitest run .it.test`, needs Docker) was not
run in planning.

Baseline, do not fix:

- `server/src/vendor/shared/contracts/eval-ci.ts` and `productionize.ts`
  differ from their client mirrors (`diff -rq`). This is a known pending
  item, outside this plan; T1 copies only the four files it changes.
- Lint warnings are baseline; add none.
- The uncommitted `server/vitest.config.ts` change is the user's.

## Testing strategy

After each task, run that package's lane (root `AGENTS.md` "Verify a change"):

- server: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'`. After T2 (and once the
  user has run `pnpm db:generate`), and after T6, T7 and T9, the integration
  lane `pnpm exec vitest run .it.test` is due, because these tasks touch the
  schema, a route and the run executor. It needs Docker, and each file starts
  a disposable Postgres.
- client: `pnpm typecheck` · `pnpm lint` · `pnpm test`; also server
  `pnpm typecheck` after T1.
- reviewer-core: `npm run typecheck` · `npm run lint` · `npm test`, then
  server `pnpm typecheck` and the server unit lane (T3).
- Final run: every lane above in all three packages, quoted output, counts
  equal to or higher than the baseline.
- Not done by any agent: the dev database, `pnpm db:migrate` (the user runs
  it), and the live app. The user checks the card in the running app.

## Risks & mitigations

- **A paid model call on page view (lazy GET).** Mitigations: compute only
  when nothing is stored; an in-flight de-dup map so two tabs or a StrictMode
  double fetch make one call; `retry: false` and `staleTime: Infinity` on the
  client; rate limit on the POST. The GET has the app's global limit only.
  The default model costs 0.14/0.28 USD per 1M tokens
  (`server/src/adapters/llm/pricing.ts:31`).
- **Prompt injection through the PR body, issues and spec files**, in both
  the classifier and the review prompt. Mitigations: every such text goes
  through `wrapUntrusted`; the classifier's output is schema-constrained; in
  the review prompt the intent is wrapped as untrusted, and the trusted
  `SCOPE_RULE` and `INJECTION_GUARD` say the intent never removes a real
  defect. Residual risk: a malicious body can make the intent claim a narrow
  scope, so the review may skip off-scope remarks. Serious ones still get one
  finding.
- **The scope rule is enforced by the prompt only.** A deterministic
  post-grounding filter is not feasible: `in_scope` is free text, not file
  paths, and grounding already keeps every finding on diff lines
  (`reviewer-core/src/grounding.ts:52-84`). The cost of relying on the prompt
  is model compliance. See decision D3.
- **Path traversal and symlinks for repo-file sources.** Mitigation: a text
  guard in `parseLinkedRefs`, and the real read through `git.readFile` →
  `readCloneFile` (realpath inside the clone, regular file).
- **Linked files are read from the default-branch clone, not the PR head.**
  A spec added by the PR itself is reported as `unavailable: not in clone`.
  That is honest, but it lowers confidence.
- **GitHub token reach.** A github.com URL to another repo is fetched with
  the user's token. That is best-effort and read-only, and capped at 5 refs.
- **Shared contract edits** (`PromptAssembly.intent`, the `review_intent`
  default). Both are additive. The default change moves workspaces without an
  override from OpenAI to OpenRouter: one without `OPENROUTER_API_KEY` gets
  `config_error` on the card, and a review run continues without an intent.
- **A schema migration conflicts with "no migration".** See decision D1.
- **Moving `diff-loader.ts`** touches the review path. T4 creates the new
  file and T9 deletes the old one; this ordering avoids two owners for one
  file. Verified by the unit and integration lanes.
- **Prompt-size growth.** The intent section is short (a sentence and two
  lists). The classifier input is capped at a 4 KB body and 12 KB of sources.

Out-of-scope discoveries:

- The octokit adapter's own `resolveLinkedIssue` matches only the first `#N`
  and has an optional keyword (`octokit.ts:126-135`). It is left unchanged;
  the intent module does its own parsing.

## Out of scope

- Fetching external (non-GitHub) URLs: no web-fetch adapter, a user decision.
- `head_sha` or timestamps on `pr_intent`, and automatic staleness
  invalidation when the PR is updated.
- The full prompt-builder logging with a correlation id (lab step 11). This
  plan logs only the classifier's own record.
- Showing the `## Intent` slot in the run-trace drawer UI. The trace stores
  it (`assembly.intent`); no screen reads it yet.
- Fixing the `eval-ci.ts` and `productionize.ts` mirror drift.
- New tests (T12 is deferred).

## Deviations from the course video

1. T10 (web-fetch adapter) is **dropped**. External URLs are listed as
   unavailable sources, not fetched (user decision).
2. Linked sources are limited to repo files under `docs/`, `specs/`, `plans/`
   and `<package>/specs/`, and to GitHub issues and PRs in every reference
   form (user decision). The video used the first `#N` and web pages.
3. **Confidence and source list are stored** (`pr_intent.context` jsonb plus
   one migration) and returned as the new `PrIntentReport`. The video stored
   only the three `Intent` fields. This meets the lab's "lower confidence"
   and "mark missing context" rule. Needs decision D1.
4. reviewer-core takes a **structured `intent?: Intent`** and renders it
   itself, with a trusted `SCOPE_RULE` appended to the system message. The
   video passed a pre-rendered `intent?: string` and put the rule in the
   server. With this change the CI runner and the studio share one rendering
   and one rule.
5. `PromptAssembly` gets an `intent` field, so the run trace records what was
   sent. The video did not mention it.
6. No new `IntentRepository` and no reuse of `ReviewRepository` by import.
   The `intent` module goes through `container.reviewRepo`, because importing
   a sibling module fails `lint:arch`. The run executor calls the module
   through a new `container.intent` getter.
7. `loadDiff` is moved to `modules/_shared/` (T4/T9) so the `intent` and
   `reviews` modules can both use it without a sibling import. The video
   reused it in place.
8. The token estimate uses the existing `container.tokenizer.count`
   (tiktoken), not `ceil(len/4)`.
9. Hunk headers come from the parsed `DiffHunk` numbers. The function context
   text after `@@` is not available, because the parser drops it
   (`reviewer-core/src/diff.ts:46-60`). Same as the video, stated here
   explicitly.
10. The GET has no explicit per-route rate limit; the POST does, as in the
    video. An in-flight de-dup map was added.
11. The pure classifier pieces are split into `helpers.ts` and `prompt.ts`,
    with I/O in `sources.ts` and `service.ts`. The video had a
    `classifier.ts` plus `references.ts`. Same content, placed by the
    `pure-module-files-stay-inside` ring rule.

## Decisions for the user

**Answered by the user (2026-11-29):** D1 — the `pr_intent.context` column with
one migration (the user runs `pnpm db:generate`); D5 — cross-repo github.com
links fetched best-effort, capped at 5. D2, D3, D4 and D6 keep the defaults
below.

- **D1. Where "lower confidence / missing context" lives.** Recommended
  default: a nullable `pr_intent.context` jsonb column (`{confidence,
  sources[]}`), with one migration from `pnpm db:generate` that the user runs.
  `Intent` is left unchanged. This is the only schema change, and it
  contradicts the earlier "no migration" decision. That decision was about
  staleness (`head_sha`); this column is about the lab's binding
  missing-context rule. The alternative, with no migration, is to work out
  confidence and sources when the intent is read, from the PR body only
  (parse refs, no fetch). Then the card could not tell a fetched issue from
  one that failed to fetch, which weakens the "unavailable link must be
  marked" requirement.
- **D2. Position of `## Intent`.** Default: between "Callers of changed
  symbols" and "Diff to review", as in the video.
- **D3. How off-scope comments are dropped.** Default: the trusted
  `SCOPE_RULE` in the prompt only. A deterministic filter is not feasible
  over free-text scope.
- **D4. Logging scope now.** Default: only the classifier's own structured
  record and the Live Log line (R10). The prompt-builder log with a
  correlation id waits for lab step 11.
- **D5. Cross-repo github.com links.** Default: fetch them best-effort with
  the user's token, capped at 5. The alternative is same-repo only.
- **D6. A spec file next to the plan.** Default: no `server/specs/006-*.md`;
  this plan is the design record.

## Red-flags check

- [x] Every requirement maps to a task: R1 → T1 and T6. R2 → T5 and T6.
  R3 → T5 and T6. R4 → T5 and T6. R5 → T5 and T2. R6 → T2, T6 and T7.
  R7 → T9. R8 → T3 and T1. R9 → T8 and T10. R10 → T6 and T9. R11 → every
  task's Acceptance, plus T12 (deferred).
- [x] Dependencies form a DAG: T1 and T4 come first. T2, T3, T5 and T8 depend
  on T1. T6 depends on T2, T4 and T5. T7 on T6. T9 on T3, T4 and T7. T10 on
  T8. T11 and T12 on T9 and T10.
- [x] Concurrent tasks have non-overlapping owned paths: Phase 2 (T2, T3, T4,
  T5, T8) touches disjoint files; Phase 4 (T9 and T10) does too.
- [x] Each hotspot file has one owner task: `container.ts` and
  `modules/index.ts` belong to T7, shared plus mirror to T1, `prReview.json`
  to T10. `mocks.ts` is untouched, because no new port is added.
- [x] Every acceptance is measurable (a command plus its expected result;
  the UI check is done by the user in the running app).
- [x] Edits to existing shared contracts are called out explicitly
  (`PromptAssembly.intent`, the `review_intent` default).
