# Intent layer
<!-- updated from: server/src/modules/intent/{service,routes,sources,helpers,prompt,constants,types}.ts, server/src/modules/_shared/diff-loader.ts, server/src/modules/reviews/run-executor.ts, server/src/modules/reviews/repository/pull.repo.ts, server/src/platform/container.ts, server/src/db/migrations/0016_plain_iron_fist.sql, server/src/vendor/shared/contracts/platform.ts, reviewer-core/src/prompt.ts, reviewer-core/src/review/run.ts, client/src/lib/hooks/intent.ts, docs/plans/intent-layer.md -->

Before a review, DevDigest works out what a pull request is meant to do and
stores it per PR as an **intent**: one summary sentence, a list of what is in
scope and a list of what is out of scope, with a confidence and the list of
sources the classifier read. This page explains how that is computed, when, and
what the review prompt does with it. The routes are listed in
[`../README.md`](../README.md); the card that shows it is described in
[`../../client/docs/pr-review-screens.md`](../../client/docs/pr-review-screens.md).

## Who computes it, and when

`IntentService` (`src/modules/intent/service.ts`) has three entry points. All
three resolve the PR through `container.reviewRepo.getPull(workspaceId, prId)`
first, so another workspace's PR is a `NotFoundError` (404).

| Entry point | Caller | Behaviour |
|---|---|---|
| `get` | `GET /pulls/:id/intent` | Returns the stored intent. When none is stored, classifies once and stores the result. |
| `recompute` | `POST /pulls/:id/intent/recompute` | Classifies again and overwrites the stored row. |
| `ensureForRun` | `RunExecutor.executeRuns` | Returns the stored intent, or classifies once, reusing the diff the run already loaded. Never throws. |

Nothing tracks staleness. A stored intent is reused until Recompute replaces it;
`pr_intent` has no head SHA or timestamp to compare (the plan lists automatic
invalidation as out of scope).

## Call sequence

```mermaid
sequenceDiagram
  participant UI as IntentCard (client)
  participant R as intent/routes.ts
  participant S as IntentService
  participant Repo as container.reviewRepo
  participant Src as sources.ts
  participant GH as GitHub / git clone
  participant LLM as review_intent model
  participant X as RunExecutor
  participant Core as reviewer-core

  UI->>R: GET /pulls/:id/intent
  R->>S: get(workspaceId, prId, req.log)
  S->>Repo: getPull, getRepo, getIntent
  alt intent stored
    Repo-->>S: intent and context
  else nothing stored
    S->>S: loadDiff (_shared), parseLinkedRefs
    S->>Src: resolveSources(refs)
    Src->>GH: getIssue or git.readFile
    GH-->>Src: text, or failure marked unavailable
    S->>LLM: completeStructured(Intent, messages)
    LLM-->>S: Intent, tokens, cost
    S->>Repo: upsertIntent(intent, context)
  end
  S-->>UI: PrIntentReport
  X->>S: ensureForRun(ws, pull, repo, diff, runLog)
  S-->>X: Intent or undefined
  X->>Core: reviewPullRequest with intent, once per agent
  Core->>Core: assemblePrompt adds Intent section and SCOPE_RULE
```

The diagram shows the two ways in. The card reads through the GET route, which
classifies only when nothing is stored. A review run asks `ensureForRun` once,
before the agent loop, and hands the same `Intent` to every agent. Only the
classifier call sees the linked sources; the review model sees the stored
structured intent.

## Classification

`compute` in `service.ts` runs these steps:

1. **Model.** `container.featureModelOverride(workspaceId, 'review_intent')`,
   else the `review_intent` entry of `FEATURE_MODELS`
   (`src/vendor/shared/contracts/platform.ts`): provider `openrouter`, model
   `deepseek/deepseek-v4-flash`. The user changes it in the feature-model
   settings.
2. **Diff.** The one passed in by a run, else `loadDiff` from
   `src/modules/_shared/diff-loader.ts` (`git diff base...head`, falling back
   to the persisted `pr_files` patches). The loader sits in `_shared` so the
   `intent` and `reviews` modules do not import each other.
3. **References.** `parseLinkedRefs(body, repo)` (`helpers.ts`) scans at most
   64,000 characters of the PR description for: github.com issue or pull URLs,
   `#N` references (read as issues of the PR's own repository), relative paths
   that end in `md`, `mdx`, `txt`, `yaml`, `yml` or `json`, and any other
   `http(s)` URL. A relative path is fetchable only under `docs/`, `specs/`,
   `plans/`, `server/specs/`, `client/specs/` or `reviewer-core/specs/`; any
   other safe path is recorded as unavailable (see "Why these choices"). The
   list is in body order and de-duplicated. The first 5
   fetchable references stay fetchable; the rest are recorded as unavailable
   with the reason `over the limit`.
4. **Sources.** `resolveSources` (`sources.ts`) turns each reference into a
   `used` or `unavailable` source:
   - A GitHub reference goes through `container.github().getIssue`, always in
     the PR's own repository. A link to another repository is never read: it is
     recorded as unavailable with the reason
     `issues of another repository are not read` (see "Why these choices").
   - A repo file goes through `container.git.readFile`, which reads the clone.
   - An external URL is never fetched: it is recorded as unavailable with the
     reason `external URLs are not fetched`.
   - A path with `..`, a leading `/`, a backslash, an empty or `.` segment or a
     NUL is recorded as unavailable (`path outside the repository is not read`)
     and never read.
   - One source is cut to 4,000 bytes, and all sources together to 12,000; a
     reference that finds the budget used up is unavailable
     (`total context size limit reached`). A failed fetch gives a fixed reason
     (`could not be fetched from GitHub`, `not found in the repository clone`);
     the error text is not copied into it.
5. **Prompt.** `buildClassifierMessages` (`prompt.ts`) builds a system message
   (untrusted blocks are data, return only the schema, do not guess at missing
   context) and a user message with the title, the description (capped at 4,000
   characters, or `No description provided.`), the used sources, a
   `## Missing context` list of unavailable ones, and `## Changed files`. Each
   piece of external text goes through `wrapUntrusted`.
6. **No changed lines.** The `## Changed files` block comes from
   `renderHunkHeaders`: per file the path, `+additions/-deletions`, and one
   `@@ -a,b +c,d @@` line per hunk, built from the parsed numbers. At most 200
   files are listed; the rest are counted in one line.
7. **Call.** `completeStructured` with the `Intent` schema, temperature 0.1 and
   `AbortSignal.timeout(60_000)`. A failure is rethrown as
   `ExternalServiceError`. A missing provider key throws before that, from
   `container.llm(provider)`, so the GET answers with that error.
8. **Store.** `reviewRepo.upsertIntent(prId, intent, context)`, where
   `context` is `{ confidence, sources }`.

### Confidence

`deriveConfidence` is deterministic and does not use the model: `low` when the
trimmed description is empty or any source is `unavailable`, otherwise `high`.
A `pr_intent` row written before migration `0016` has a null `context`;
`getIntent` returns it as `{ confidence: 'low', sources: [] }`
(`src/modules/reviews/repository/pull.repo.ts`).

### Concurrency

`IntentService` keeps an in-memory map from PR id to the running promise.
`get`, `recompute` and `ensureForRun` all go through `computeOnce`, so while one
classification of a PR runs, another caller for the same PR receives the same
promise and no second model call is made, including a Recompute that arrives
during a lazy compute. The entry is removed in `finally`. The map is per
process, like the run bus (see [Review run lifecycle](review-run-lifecycle.md)).

## Storage

`pr_intent` is owned by the `reviews` module. The `intent` module writes
through `container.reviewRepo`, not through its own repository. Migration
`0016_plain_iron_fist.sql` adds the nullable `context jsonb` column.

## In a review run

`RunExecutor.executeRuns` calls
`container.intent.ensureForRun(workspaceId, pull, repo, diff, runLog)` right
after the `Diff ready` line and before the agent loop, then passes the result
into each `reviewPullRequest` call as `intent` (only when defined). The call goes
through the container getter `container.intent`, which builds `IntentService`
lazily, because `lint:arch` forbids one module importing another.

`ensureForRun` never throws. The lines come from the pure formatters in
`src/modules/intent/run-log.ts`; the Live Log shows the message text only, so
everything the user needs is in the text:

- stored intent: `Intent loaded from cache — no model call (the stored intent
  does not record its model); confidence …, N in scope, M out of scope`, then
  the sources line;
- computed: `Intent ready — model provider/model (provider reported <id>, only
  when it differs); confidence …, N in scope, M out of scope`, then
  `Intent tokens — classifier input ~A vs full diff ~B (saved C, P%); provider
  reported X in / Y out`, then the sources line. When the run joined a
  classification already in progress, the tokens line says the figures were not
  measured;
- sources line: `Intent sources — u/n used: kind ref status; …`, with `(reason)`
  after an unavailable source, at most 10 entries and then `; +N more`, or
  `none linked in the PR description`. An external URL loses its userinfo, query
  and fragment; every reference and reason is one line and capped at 200
  characters;
- any error: `Intent unavailable — model provider/model; reason: <reason>`
  (`model not resolved` when the model could not be resolved), and the run goes
  on without an intent.

A recording adapter (`recordClassification`) hands `compute()` a logger that
keeps the `intent: classified` record instead of writing it as a Live Log line;
`ensureForRun` logs it as the `data` of the `Intent tokens` line (sources
replaced by their sanitised form), so the stdout mirror keeps every field.

## In the review prompt

`assemblePrompt` in `reviewer-core/src/prompt.ts` renders the intent only when
`parts.intent.intent` is not blank. It then adds a `## Intent` section, wrapped
as untrusted, between the callers section and `## Diff to review`, appends the
trusted `SCOPE_RULE` to the system message, and records the rendered text in
`assembly.intent`. With no intent, or a blank one, there is no section and no
rule, and `assembly.intent` is `null`. `reviewer-core/src/review/run.ts` passes
`input.intent` into `promptParts`. See
[`../../reviewer-core/README.md`](../../reviewer-core/README.md).

## Logging

Each classification writes one record, `intent: classified`, through the logger
it is given (`req.log` from a route). On the run path the same record is the
`data` of the `Intent tokens` line, not a bare line. It holds the PR id,
provider, model, the sources as kind, reference, status, reason and size in
bytes, the confidence, `inputTokens`, `fullDiffTokens`, `savedTokens`,
`savedPct`, the billed `tokensIn` and `tokensOut`, `costUsd` (`null` when the
provider reports none) and `durationMs`. Token estimates use
`container.tokenizer.count`. The record carries no description, diff or source
text.

## Why these choices

- Why the classifier gets hunk headers and no changed lines, and why the stored
  intent is wrapped as untrusted in the review prompt: the plan states the aim
  (a cheap call, injection safety) in `docs/plans/intent-layer.md`, "Risks &
  mitigations". The scope rule is enforced by the prompt alone; the plan gives
  free-text scope as the reason a code filter was not built.
- Why a repo-file reference is limited to document folders: a safe relative
  path is read only when it starts with one of `REPO_DOC_PREFIXES`
  (`src/modules/intent/constants.ts`): `docs/`, `specs/`, `plans/`,
  `server/specs/`, `client/specs/` and `reviewer-core/specs/`. `e2e/specs/` is
  left out on purpose, because it holds test flows, not design documents
  (comment in `constants.ts`). Any other path is recorded as an unavailable
  source with the reason `only files under docs/, specs/ or plans/ are read`
  (`REASON_OUTSIDE_DOC_FOLDERS`) and is never read
  (`parseLinkedRefs`, `helpers.ts`). The user chose these folders (plan R3 and
  its deviation 2, `docs/plans/intent-layer.md`), so that only plan and spec
  documents reach the model, not configuration or code files. The plan records
  this as a user decision and gives no further reason.
- Why an issue of another repository is not read: the PR author writes the link,
  but the read uses the workspace's token, so the author could make the server
  show a private issue they cannot open. `specs/006-prompt-security-followups.md`,
  item 5, holds the decision, the objections and what it does not cover.
