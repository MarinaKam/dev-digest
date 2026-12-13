# Blast Radius — Development Plan

Branch `feat/l04-homework` (D10). Source of truth for every requirement:
`docs/plans/blast-radius/hw-requirements.md` (P1.1–P1.8, P2.1–P2.9,
P3.1–P3.7, process requirements, demo script, decisions D1–D13, all accepted
by the user). The user's rule: do as the course does, skip nothing; optional P3
items are in scope.

Pipeline (process requirement): `planner` (this file) → `implementer` per task
(T1–T13) → `architecture-reviewer` ∥ `plan-verifier` (T14) → the user runs
`/pr-self-review` → the main session commits, pushes and opens the PR.

## Overview

The PR page **Overview** tab gets a **Blast radius** card in a two-column row,
`Intent | Blast radius`, above the description. The card answers "what else in
the repo can this diff break": the symbols declared in the changed files, who
imports or calls them (`file:line`, a link to that exact line on GitHub), and
the HTTP endpoints and crons in those callers' files. A header shows counter
chips (symbols, callers, endpoints, cron/jobs) and the server's summary line. A
Tree / Graph switch shows the same map as a collapsible tree or as a
four-column graph (symbols → callers → endpoints → crons) with hover
highlighting, tooltips and a full-screen view. A footer accordion lists prior
PRs of this repo that touched the same files. When the index is incomplete, a
badge names the reason and a **Resync** button starts `POST /repos/:id/resync`.
When the index is complete and nothing calls the changed symbols, the card says
so in words.

The data comes from a new route, `GET /pulls/:id/blast`. It reads the PR's
changed files, reads the repo-intel index state, calls
`container.repoIntel.getBlastRadius` once with the clone-reparsing fallback
switched off, maps the flat callers to grouped `downstream` in a pure function,
and returns a response validated by the extended `BlastRadius` contract. No
model call, no re-parse of the repo. The `devdigest_get_blast_radius` MCP tool
stops being a stub and returns the same response through the same route.

## Requirements

Each requirement names its homework ids. "User step" items are done by the
user or by the main session after the code, not by an implementer.

- R1 (P1.1, D6, D7): The Overview tab renders a Blast radius card next to the
  Intent card (two columns, equal height), above the description.
- R2 (P1.2, D7): The card header shows four counter chips — symbols, callers,
  endpoints, cron/jobs — and, under them, the route's `summary` string. The
  chip numbers equal the numbers in `summary` for the same response.
- R3 (P1.3, P3.1, D7): Under each changed symbol, as a collapsible tree (first
  symbol open): its callers as `↳ file:line` plus the caller name, then its
  endpoint chips and, in a separate row, its cron chips.
- R4 (P1.4, D9): On a test PR in the fork that changes a shared function, the
  card shows ≥ 2 real callers and ≥ 1 HTTP endpoint (user steps U4–U5, with the
  target chosen in T4).
- R5 (P1.5, D11): Every `file:line` is a link to
  `githubBlobUrl(repoFullName, indexed_sha, file, line)`, opened in a new tab.
  When `indexed_sha` differs from the PR head, a hint says so.
- R6 (P1.6, D4, P2.7, P3.6): If the index status is `full`, the response is
  not degraded and nothing calls the changed symbols, the card shows the
  `noDownstream` text. If the response is `degraded`, a badge shows a
  reason-specific label and a Resync button calls `POST /repos/:id/resync`;
  after the resync finishes the card refetches.
- R7 (P1.7, P2.8, D8): `devdigest_get_blast_radius(repo, pr)` calls
  `GET /pulls/:id/blast` and returns its body unchanged; real `outputSchema`,
  `readOnlyHint: true`, a short "when to call" description, a 404 text that
  tells the agent what to pass. `INSTRUCTIONS` and the MCP README mention it.
- R8 (P1.8, P2.9): An open PR in the fork with the template filled in, which
  subagent did what, and a 1–3 min demo video (user steps U7–U9).
- R9 (P2.1, D12): A request writes one info log line that says the blast was
  read from the repo-intel index, with the index status and sha. The route
  never reaches the facade's clone-reparsing fallback.
- R10 (P2.2, D1): The route declares `response: { 200: BlastRadiusResponse }`;
  the integration test parses every response with `BlastRadius`.
- R11 (P2.3, P2.5, P3.5, D13): The pure mapper (flat callers → grouped
  downstream, endpoints and crons per group from `factsByFile`) is unit-tested,
  including: a caller in the symbol's own file is dropped; symbols ordered by
  max caller rank desc, then caller count desc, then name.
- R12 (P2.4): The blast module calls no LLM: no `llm`, `LLMProvider` or
  `container.llm` in `server/src/modules/blast/`.
- R13 (P2.6, D2, D3): The facade caps callers at `MAX_CALLERS_PER_SYMBOL` per
  changed symbol (not 20 in total). The response's `limits` carry
  `max_callers_per_symbol` and `bfs_depth`, read from
  `server/src/modules/repo-intel/constants.ts` by the facade; nothing in the
  client hard-codes 20 or 2. Blast stays one hop (D3, listed as not done).
- R14 (P3.2, D6): A Tree / Graph segmented switch; the graph has four columns
  with counted headers, a legend, bezier edges, hover highlighting (symbol →
  downstream; endpoint/cron → upstream; caller → tooltip only) and native
  tooltips, plus a button that opens it full screen in a modal (URL unchanged).
- R15 (P3.3, D5): "Prior PRs touching these files": PRs of the same repo in the
  same workspace whose `pr_files` overlap this PR's changed files, excluding
  this PR, newest first, at most `PRIOR_PRS_LIMIT`; collapsed accordion with a
  count; rows `#number title` and a relative date.
- R16 (P3.4): Endpoints and crons are shown apart (separate chip rows in the
  tree, separate columns in the graph, separate counters).
- R17 (P3.7): Every new label comes from `client/messages/en/blast.json`.
- R18: Every existing check of `server/`, `client/` and `mcp-server/` stays
  green; lint warnings do not grow (see Baseline).
- R19 (process, demo): Docs updated (`server/README.md`, MCP README, the four
  touched `INSIGHTS.md`) and a demo scenario
  `docs/demos/feat-l04-homework.md` covering LMS steps 1–7 in 1–3 min.

## Affected modules & contracts

- `server/src/vendor/shared/contracts/brief.ts` + mirror
  `client/src/vendor/shared/contracts/brief.ts`: `BlastRadius` and
  `BlastCaller` extended (callout below).
- `server/src/vendor/shared/contracts/review-api.ts` + mirror: new alias
  `BlastRadiusResponse = BlastRadius` (as `SmartDiffResponse`).
- `server/src/modules/repo-intel/` (`service.ts`, `types.ts`, `README.md`):
  per-symbol cap (D2), `allowFallback` option (D12), `limits` in the result
  (P2.6), own-file guard (P2.5).
- `server/src/modules/blast/` (new): `constants.ts`, `types.ts`, `helpers.ts`,
  `repository.ts`, `service.ts`, `routes.ts`.
- `server/src/modules/index.ts`: register `blast` (hotspot, one owner: T8).
- `server/test/`: `contracts.test.ts`, new `repo-intel-blast.test.ts`,
  `blast-helpers.test.ts`, `blast-service.test.ts`, `blast.it.test.ts`.
- `client/src/lib/hooks/blast.ts` (new): `blastKeys`, `useBlastRadius`,
  `useRefreshBlast`.
- `client/src/test/fixtures/blast.ts` (new): `makeCaller`, `makeDownstream`,
  `makeBlast`.
- `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/`
  (new folder, next to `IntentCard`), `OverviewTab/`, `PrDetailView.tsx`.
- `client/messages/en/blast.json` (hotspot, one owner: T3).
- `mcp-server/src/`: `core/ports.ts`, `http/client.ts`,
  `tools/get-blast-radius.ts`, `format.ts`, `index.ts`; `mcp-server/README.md`.
- Docs: `server/README.md`, `server/INSIGHTS.md`,
  `server/src/modules/repo-intel/INSIGHTS.md`, `client/INSIGHTS.md`,
  `mcp-server/INSIGHTS.md`, `docs/demos/feat-l04-homework.md`,
  `docs/plans/blast-radius/test-prs.md`.

Not touched: `server/src/platform/container.ts` (the `repoIntel` override
already exists, `container.ts:64`), `server/src/adapters/mocks.ts` (tests use a
local fake `RepoIntel`), `server/src/db/schema/**` and migrations (D5 uses
existing columns), `client/src/lib/hooks/repo-intel.ts` (reused as is).

### Contracts — explicit callout: edits to existing shared contracts

Checked: `BlastRadius`, `BlastCaller`, `PrBrief` and `PrHistory` are used
nowhere in `server/src`, `client/src`, `reviewer-core/src` or `mcp-server/src`
outside `vendor/shared` (`grep -rn -e BlastRadius -e PrBrief -e PrHistory`);
the only consumer is the fixture in `server/test/contracts.test.ts:81-112`.
`mcp-server` type-checks against `../server/src/vendor/shared`
(`mcp-server/tsconfig.json:19-20`), so it is a consumer too.

1. **Changed** `BlastCaller` (additive, required fields): add
   `endpoints: z.array(z.string())` and `crons: z.array(z.string())` — the facts
   of that caller's file. Needed for the graph's caller → endpoint and caller →
   cron edges (D6, video §5); the group-level lists cannot tell which caller
   reaches which endpoint. This field is not in D1's list: it is the smallest
   addition that makes D6 drawable (Open question Q2).
2. **Changed** `BlastRadius` (D1 + D11), required fields:
   ```ts
   export const BlastDegradedReason = z.enum([
     'flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data', 'read_error',
   ]);
   export const BlastIndexStatus = z.enum(['full', 'partial', 'degraded', 'failed']);
   export const BlastLimits = z.object({
     max_callers_per_symbol: z.number().int(),
     bfs_depth: z.number().int(),
   });
   export const BlastRadius = z.object({
     changed_symbols: z.array(ChangedSymbol),
     downstream: z.array(DownstreamImpact),
     summary: z.string(),
     degraded: z.boolean(),
     reason: BlastDegradedReason.nullable(),
     index_status: BlastIndexStatus,
     indexed_sha: z.string().nullable(),       // D11: link SHA
     history: z.array(PrHistoryItem),          // D5
     limits: BlastLimits,                      // P2.6
   });
   ```
   The first five reasons equal repo-intel's `DegradedReason`
   (`repo-intel/types.ts:27-32`); `read_error` is new: the index read threw (a
   DB error, hw-requirements §7 "Throwing"). `PrHistoryItem` is declared later
   in the file today (`brief.ts:92`), so the "PR History" block moves above
   "Blast radius" unchanged.
3. `PrBrief.blast` composes `BlastRadius`, so a `PrBrief` now needs the new
   fields too. Nothing builds a `PrBrief` today (grep above); accepted.
4. **New** `BlastRadiusResponse = BlastRadius` in `review-api.ts`, beside
   `SmartDiffResponse` (`review-api.ts:71`).

Baseline drift that stays: `eval-ci.ts` and `productionize.ts` differ between
the two copies before this plan (see Baseline). Only `brief.ts` and
`review-api.ts` are copied.

## Architecture changes

Rings follow `server/AGENTS.md` "Dependency direction". `lint:arch` forbids an
import from a sibling module (`.dependency-cruiser.cjs:73-80`, rule
`no-import-from-a-sibling-module`), `import type` included. So `blast/` never
imports `repo-intel/types.ts` or `repo-intel/constants.ts`: it declares its own
structural types (the port on the consumer side) and gets the limits from the
facade's result.

- `server/src/modules/repo-intel/types.ts`, **Domain**:
  - `BlastResult` gains `limits: { maxCallersPerSymbol: number; bfsDepth: number }`.
  - `RepoIntel.getBlastRadius(repoId, changedFiles, opts?: BlastReadOptions)`
    with `BlastReadOptions { allowFallback?: boolean }`, default `true`, so the
    behaviour for any other caller is unchanged (today the only other mention
    is the README line).
- `server/src/modules/repo-intel/service.ts`, **Application**:
  - `tryPersistentBlast`: replace the global `callers.sort(...)` +
    `slice(0, MAX_CALLERS_PER_SYMBOL)` (`service.ts:369`, `:383`) by: group by
    `viaSymbol`, sort each group by rank desc, then file, then line; keep the
    first `MAX_CALLERS_PER_SYMBOL` of each group; flatten in group order (D2).
  - Drop a caller whose file declares a changed symbol of the same name (P2.5
    guard; today it holds only because same-file refs keep NULL `decl_file`,
    hw-requirements §7).
  - `getBlastRadius(..., { allowFallback: false })`: when the persistent path
    returns `null` (flag off, or no `full`/`partial` index), return the empty
    result with `degraded: true` and `reason: 'flag_off'` (flag off) or
    `'no_data'`, instead of entering the ripgrep/`readClone` fallback
    (`service.ts:225-300`).
  - Every return path sets
    `limits: { maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL, bfsDepth: BFS_DEPTH }`.
- `server/src/modules/blast/constants.ts`, **Domain**: `PRIOR_PRS_LIMIT = 10`;
  `UNKNOWN_LIMITS = { maxCallersPerSymbol: 0, bfsDepth: 0 }` (used only when
  the facade threw and could not report its limits, Risk R-4).
- `server/src/modules/blast/types.ts`, **Domain** (structural copies; the
  consumer-side port of the facade result):
  `BlastSourceCaller { file; symbol; viaSymbol; line; rank }`,
  `BlastSource { changedSymbols; callers; factsByFile?; degraded?; reason?; limits }`,
  `BlastIndexInfo { status: 'full'|'partial'|'degraded'|'failed'; lastIndexedSha: string; reason?: string; degradedReason?: string }`,
  `BlastPullRef { id; repoId; number }`,
  `PriorPull { number; title; author; updatedAt: Date | null; openedAt: Date | null; overlap: string[] }`,
  `IndexVerdict { degraded: boolean; reason: BlastDegradedReason | null }`.
- `server/src/modules/blast/helpers.ts`, **Domain, pure** (covered by
  `pure-module-files-stay-inside`):
  - `indexVerdict(info: BlastIndexInfo): IndexVerdict` (D4): `full` → not
    degraded; `partial` → degraded, `index_partial`; `failed` → degraded,
    `index_failed`; `degraded` → degraded, reason = `degradedReason` if it is a
    `BlastDegradedReason`, else `reason` if it is one, else `no_data`.
  - `groupDownstream(source): DownstreamImpact[]`: one group per distinct
    changed-symbol name; callers of the group = `callers` with that
    `viaSymbol`, minus any caller whose `file` declares a changed symbol of
    that name (P2.5), deduped by `file:line:symbol`; each caller gets
    `endpoints`/`crons` from `factsByFile[file]` (empty arrays when absent);
    group `endpoints_affected` / `crons_affected` = sorted distinct union over
    the group's caller files. Groups ordered by D13: max caller rank desc (a
    group with no callers sorts last), then caller count desc, then name asc.
  - `blastSummary(downstream): string` →
    `"{S} symbols · {C} callers · {E} endpoints · {K} crons"`, S = groups,
    C = Σ callers, E/K = distinct endpoints/crons over all groups.
  - `toHistoryItems(rows: PriorPull[]): PrHistoryItem[]`:
    `merged_at = (updatedAt ?? openedAt)?.toISOString() ?? ''` (D5: no
    `merged_at` column), `notes = ''`, `files_overlap = overlap`.
  - `toBlastRadius({ source, verdict, info, history }): BlastRadius`:
    assembles the response; `limits` mapped to snake_case;
    `indexed_sha = info.lastIndexedSha || null`;
    `degraded = verdict.degraded || source.degraded === true`;
    `reason = verdict.reason ?? source.reason ?? null` (P2.7: the facade's own
    reason reaches the response when the index state looked fine);
    `index_status = info.status`.
- `server/src/modules/blast/repository.ts`, **Infrastructure**, read-only read
  model (server `AGENTS.md`: a grouped read for one screen may join other
  modules' tables):
  - `findPull(workspaceId, prId): Promise<BlastPullRef | undefined>`.
  - `listChangedFiles(workspaceId, prId): Promise<string[]>` — `pr_files`
    joined to `pull_requests` for the workspace scope (`pr_files` has no
    workspace column; same as `smart-diff/repository.ts:23-34`).
  - `listPriorPulls(workspaceId, repoId, prId, paths, limit): Promise<PriorPull[]>`
    — one query: `pull_requests` ⋈ `pr_files` where `workspace_id`, `repo_id`,
    `pr.id <> prId`, `pr_files.path IN paths`; group by PR;
    `array_agg(DISTINCT path ORDER BY path)`; order by
    `coalesce(updated_at, opened_at) desc nulls last, number desc`; `limit`.
    Returns `[]` without a query when `paths` is empty.
- `server/src/modules/blast/service.ts`, **Application**:
  `BlastService(container)` builds `new BlastRepository(container.db)` (as
  `SmartDiffService`). `get(workspaceId, prId, log: Logger)`
  (`Logger` from `../_shared/logger.js`):
  1. `findPull` → `NotFoundError('Pull request not found')`.
  2. `Promise.all([repo.listChangedFiles(...), readIndex(pull.repoId)])`;
     `readIndex` wraps `container.repoIntel.getIndexState` in try/catch: a
     throw gives `{ status: 'degraded', lastIndexedSha: '', degradedReason: 'read_error' }`
     and a `log.warn`.
  3. `verdict = indexVerdict(info)`.
  4. Exactly one facade read per request (process requirement):
     `container.repoIntel.getBlastRadius(pull.repoId, files, { allowFallback: false })`.
     For a `failed`/`degraded` index the facade's persistent path returns
     `null` and, with `allowFallback: false`, the facade answers the degraded
     empty result with `limits`, never touching the clone (D12). A throw →
     `log.warn({ err: message, prId, repoId }, 'blast: index read failed')`,
     an empty source with `degraded: true`, `reason: 'read_error'` and
     `UNKNOWN_LIMITS`.
  5. `history = toHistoryItems(await repo.listPriorPulls(...))`.
  6. `log.info({ prId, repoId, indexStatus, indexedSha, changedFiles, symbols, callers, degraded, reason, source: 'repo-intel-index', reparsed: false }, 'blast: read from repo-intel index (no re-parse)')`
     (P2.1).
  7. return `toBlastRadius(...)`.
  No model, no clone, no `codeIndex`, no `sourceParser`.
- `server/src/modules/blast/routes.ts`, **Edge**: `GET /pulls/:id/blast`,
  `schema: { params: IdParams, response: { 200: BlastRadiusResponse } }`,
  `getContext` first, then `service.get(workspaceId, req.params.id, req.log)`
  (as `intent/routes.ts:16-22`). Write `app.get('/pulls/:id/blast', …` with the
  path on the same line as `app.get(`: the indexer's endpoint regex is per
  line (`adapters/codeindex/extract.ts:186`), so the new route stays visible to
  the next blast map.
- `server/src/modules/index.ts`, **Edge**: `import blast from './blast/routes.js'`
  and a `blast` entry.
- Client (all Client Components; `client/AGENTS.md` Architecture):
  - `client/src/lib/hooks/blast.ts`:
    `blastKeys = { all: ["blast"] as const, pull: (prId) => ["blast", prId] as const }`;
    `useBlastRadius(prId)` =
    `useQuery({ queryKey: blastKeys.pull(prId), queryFn: () => api.get<BlastRadiusResponse>(\`/pulls/${prId}/blast\`), enabled: !!prId })`;
    `useRefreshBlast(prId)` returns a function that invalidates
    `blastKeys.pull(prId)`. `import type` only from `@devdigest/shared`.
  - `BlastRadiusCard/` beside `IntentCard/`, with nested parts (each a part of
    the card, deleted with it — `frontend-architecture` nesting rule, as
    `IntentCard/IntentScopeList`): `BlastSummary/`, `BlastTree/`
    (+ `BlastSymbolRow/`), `BlastGraph/`, `BlastGraphModal/`,
    `BlastIndexNotice/`, `PriorPrsAccordion/`, `ViewToggle/`,
    `hooks/useBlastResync.ts`, `helpers.ts`, `constants.ts`, `styles.ts`,
    `index.ts`.
  - The view (`tree` | `graph`) lives in the URL as `?blast=graph` through
    `useQueryParams` (linkable view state, `client/AGENTS.md`; same as
    `?order=` in `DiffTab`). The full-screen modal is local state (the video:
    the URL does not change).
  - `OverviewTab` takes `repoId`, `repoFullName`, `headSha` from
    `PrDetailView` (it has them: `PrDetailView.tsx:24`, `pr.head_sha`).

```mermaid
sequenceDiagram
  participant Card as BlastRadiusCard (client)
  participant R as blast/routes.ts
  participant S as BlastService
  participant Repo as BlastRepository
  participant RI as container.repoIntel (facade)
  participant H as blast/helpers.ts

  Card->>R: GET /pulls/:id/blast
  R->>S: get(workspaceId, prId, req.log)
  S->>Repo: findPull (workspace-scoped) -> 404 if absent
  par
    S->>Repo: listChangedFiles(prId)
  and
    S->>RI: getIndexState(repoId)
  end
  S->>H: indexVerdict(state) (D4)
  S->>RI: getBlastRadius(repoId, files, {allowFallback:false}) once (D12, D2 cap inside)
  S->>Repo: listPriorPulls(repo, files) (D5)
  S->>H: groupDownstream + blastSummary + toBlastRadius
  S-->>R: BlastRadius + log "read from repo-intel index"
  R-->>Card: 200, validated by BlastRadiusResponse
```

The diagram shows that one request reads only Postgres: the index state, the
index through the facade (never the clone), and the PR tables. Grouping,
order, degradation and the summary are pure functions.

### Task DAG

```mermaid
flowchart LR
  T1[T1 contract + mirror] --> T5[T5 blast domain + helper tests]
  T2[T2 repo-intel facade D2/D12] --> T5
  T1 --> T6[T6 client hook + fixture]
  T1 --> T7[T7 MCP tool]
  T5 --> T8[T8 repo + service + route + registry]
  T3[T3 blast.json keys] --> T9[T9 summary/tree/notice/history]
  T6 --> T9
  T3 --> T10[T10 graph + modal]
  T6 --> T10
  T8 --> T11[T11 service unit + route it tests]
  T9 --> T12[T12 card + Overview layout + wiring]
  T10 --> T12
  T4[T4 test-PR targets, read-only] --> T13[T13 docs + insights + demo]
  T7 --> T13
  T11 --> T13
  T12 --> T13
  T13 --> T14[T14 arch-review ∥ plan-verify]
```

Waves: W1 = T1, T2, T3, T4 · W2 = T5, T6, T7 · W3 = T8, T9, T10 ·
W4 = T11, T12 · W5 = T13 · W6 = T14 · then user steps U1–U9. Tasks inside one
wave own disjoint files.

## Brief repeated in every task (hard rules)

Every implementer, test-writer and reviewer brief starts with these lines:

- Never open or call `localhost:3000` / `localhost:3001`, never click in the
  live app, never run SQL, seed or migrate against the development database.
  Verify with package checks and test suites only (integration tests use their
  own disposable Postgres).
- No installs (`pnpm install`, `npm install`, `pnpm add`), no lock-file edits
  (`client/pnpm-lock.yaml`, `server/pnpm-lock.yaml`,
  `mcp-server/pnpm-lock.yaml`), no new dependency. `@testing-library/user-event`
  is not installed in `client/`: use `fireEvent`.
- No migration: never edit `server/src/db/migrations/**`, do not change
  `server/src/db/schema/**` (D5 uses existing columns).
- Never run `biome lint --write`. Fix only the lines you touched. Lint
  warnings must not grow (Baseline numbers below). Silence one line only with
  `// biome-ignore lint/<group>/<rule>: <reason>`; never add to the `overrides`
  list in `biome.json`.
- Do not stage, commit, push or create a branch; the main session commits. No
  worktrees, least of all inside the project.
- Edit only your Owned paths: other agents edit their files at the same time.
  The working tree already holds other sessions' changes
  (`.claude/skills/README.md`, `.claude/skills/lesson-analysis/`,
  `docs/plans/auto-pr-review.md`, `server/specs/007-auto-pr-review.md`); leave
  them alone.
- All artifacts in English. Quote check output, do not summarise it.

## Phased tasks

### Phase 1 — Contract, facade, messages, test-PR targets (parallel: T1, T2, T3, T4)

#### T1 — Extend the blast contract and mirror it
- Action:
  - In `server/src/vendor/shared/contracts/brief.ts`: move the "PR History"
    block (`PrHistoryItem`, `PrHistory`) above "Blast radius", unchanged. Add
    `endpoints` and `crons` (both `z.array(z.string())`) to `BlastCaller`. Add
    `BlastDegradedReason`, `BlastIndexStatus`, `BlastLimits` and the new
    `BlastRadius` fields exactly as in "Contracts — explicit callout". Export
    each schema and its inferred type under one name.
  - In `server/src/vendor/shared/contracts/review-api.ts`: import
    `BlastRadius` from `./brief.js` and add
    `export const BlastRadiusResponse = BlastRadius;` and its type, next to
    `SmartDiffResponse`.
  - Copy both files byte for byte to `client/src/vendor/shared/contracts/`.
  - In `server/test/contracts.test.ts:81-93`: give the `BlastRadius` fixture
    the new fields (`endpoints`/`crons` on the caller; `degraded: false`,
    `reason: null`, `index_status: 'full'`, `indexed_sha: 'abc'`,
    `history: []`, `limits: { max_callers_per_symbol: 20, bfs_depth: 2 }`), and
    add one test: `BlastRadius` rejects a body without `degraded`, and accepts
    `reason: 'read_error'` with `index_status: 'degraded'`.
- Module: shared contracts (server + client mirror)
- Type: backend
- Skills to use: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `server/src/vendor/shared/contracts/review-api.ts`, `client/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/review-api.ts`, `server/test/contracts.test.ts`
- Depends-on: none
- Known gotchas: the server copy is the source of truth; mirror at once (root
  `AGENTS.md`). `eval-ci.ts` and `productionize.ts` already differ between the
  copies — baseline, do not touch. `mcp-server` type-checks against
  `../server/src/vendor/shared`, so run its typecheck too. Zod `const`s must be
  declared before use, hence the block move.
- Risk: medium (an edit to an existing contract; callout above)
- Acceptance:
  - `diff /Users/marie/WebstormProjects/dev-digest/server/src/vendor/shared/contracts/brief.ts /Users/marie/WebstormProjects/dev-digest/client/src/vendor/shared/contracts/brief.ts`
    and the same for `review-api.ts` print nothing.
  - `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts`
    pass (20 tests, was 19).
  - `cd client && pnpm typecheck` and `cd mcp-server && pnpm typecheck` exit 0.

#### T2 — repo-intel facade: per-symbol cap, no-fallback option, limits (D2, D12, P2.5, P2.6)
- Action: as in Architecture changes for `repo-intel/types.ts` and
  `repo-intel/service.ts`. In `repo-intel/README.md` update the
  `getBlastRadius` line (`README.md:41`): per-symbol cap, one hop,
  `allowFallback: false` skips the clone fallback, result carries `limits`.
  Create `server/test/repo-intel-blast.test.ts` (hermetic; build the service as
  `repo-intel-facade-degraded.test.ts:18-41` does and patch `repo` with
  `tryGetIndexState`, `getSymbolRows`, `getResolvedCallers`, `getFileFacts`,
  `getRepoBasics`):
  1. "caps callers per changed symbol, not in total": symbol `hot` has 25
     callers of rank 0.9, symbol `cold` 3 callers of rank 0.1 → the result has
     20 `hot` callers and all 3 `cold` callers (fails on today's code: `cold`
     gets 0).
  2. "keeps the highest-ranked callers of each symbol" (ties broken by file,
     then line).
  3. "drops a caller in the file that declares the symbol" (a resolved caller
     row whose `fromPath` is the declaring file).
  4. "allowFallback false never reads the clone": index state `null` → result
     `degraded: true, reason: 'no_data'`, and `getRepoBasics`,
     `container.codeIndex.symbols` and `container.sourceParser` (spies that
     throw) are never called; flag off → `reason: 'flag_off'`.
  5. "every result carries limits from constants" →
     `{ maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL, bfsDepth: BFS_DEPTH }` on
     the persistent, degraded and fallback paths.
- Module: server / repo-intel
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/types.ts`, `server/src/modules/repo-intel/README.md`, `server/test/repo-intel-blast.test.ts`
- Depends-on: none
- Known gotchas: other modules use the facade only (`repo-intel/AGENTS.md`);
  every facade method degrades instead of throwing on missing data, but the
  persistent path's DB reads are unguarded (`service.ts:221`, `:320-372`) —
  leave that; the blast service catches. `BFS_DEPTH` is unused by blast (one
  hop, D3); do not implement depth 2. Keep `allowFallback` default `true`. The
  indexer tests build container literals with only some fields
  (`server/INSIGHTS.md` 2026-11-27): touch no container getter.
- Risk: medium (changes the facade result order and size)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exit 0 with no new warning; `pnpm exec vitest run --exclude '**/*.it.test.ts' repo-intel indexer`
  passes including the 5 new tests; the report states that test 1 fails when
  the cap is reverted to `callers.slice(0, MAX_CALLERS_PER_SYMBOL)`.

#### T3 — Blast messages
- Action: In `client/messages/en/blast.json` keep every existing key and add:
  - `title` "Blast radius"; `loadError` "Could not load the blast radius";
    `retry` "Retry"; `viewToggle` "Blast radius view"; `expandGraph`
    "Full screen"; `limits` "Up to {count} callers per symbol, one hop".
  - `callerCount` becomes `"{count, plural, one {# caller} other {# callers}}"`.
  - `callerLink` "Open {file}:{line} on GitHub"; `toggleSymbol` "Show or hide
    the callers of {name}"; `endpoints` "Endpoints"; `crons` "Cron / jobs".
  - `shaHint` "Caller lines come from the indexed commit {indexed}; the PR head
    is {head}."
  - `index`: `badge` "Incomplete index", `resync` "Resync", `resyncing`
    "Resyncing…", `reason`: `flag_off` "Repo intelligence is turned off on the
    server.", `index_failed` "Indexing this repo failed.", `index_partial`
    "The index is partial, so some callers may be missing.", `repo_too_large`
    "The repo is too large to index fully.", `no_data` "This repo has not been
    indexed yet.", `read_error` "The index could not be read."
  - `history`: `title` "Prior PRs touching these files", `empty` "No prior PRs
    touched these files.", `overlap`
    "{count, plural, one {# file} other {# files}} overlap".
  - `graph` (keep `empty`, `ariaLabel`): `title` "Blast radius graph",
    `column`: `symbols` "{count} symbols", `callers` "{count} callers",
    `endpoints` "{count} endpoints", `crons` "{count} crons"; `legend`:
    `symbol` "Changed symbol", `caller` "Caller", `endpoint` "Endpoint",
    `cron` "Cron / job".
- Module: client / messages
- Type: ui
- Skills to use: frontend-architecture
- Owned paths: `client/messages/en/blast.json`
- Depends-on: none
- Known gotchas: message keys are camelCase (`client/AGENTS.md`); the `blast`
  namespace is auto-loaded (`client/src/i18n/request.ts:19` reads every file in
  the folder). Reason keys equal the contract enum values exactly, so the
  component looks them up as `index.reason.<reason>`.
- Risk: low
- Acceptance: `node -e "const m=require('/Users/marie/WebstormProjects/dev-digest/client/messages/en/blast.json');for(const r of ['flag_off','index_failed','index_partial','repo_too_large','no_data','read_error']) if(!m.index.reason[r]) throw r;for(const k of ['title','loadError','retry','viewToggle','expandGraph','limits','callerLink','toggleSymbol','endpoints','crons','shaHint','noDownstream']) if(!m[k]) throw k;if(!m.history.title||!m.graph.legend.cron||!m.graph.column.crons) throw 'nested';console.log(m.history.title)"`
  prints `Prior PRs touching these files`; `cd client && pnpm test` stays at
  530 passed.

#### T4 — Test-PR targets (D9), read-only research
- Action: Write `docs/plans/blast-radius/test-prs.md` (English) with the two
  test PRs the user will open in the fork after the feature works, each with:
  file, the exact small edit (body change of the function, no signature
  change), why it qualifies, the expected map, branch name, and the git/gh
  commands for the session (U4). Findings already established by the planner
  (verify them again, read-only):
  - **No function of `server/src/modules/reviews/helpers.ts` can show an
    endpoint.** Its importers are `reviews/findings.ts`, `reviews/service.ts`
    (re-export) and `reviews/run-executor.ts`; none is a routes file
    (`reviews/routes.ts:1-8` imports only `ReviewService`). Blast is one hop
    and endpoints come from the caller file's own facts, so P1.4 (≥ 1
    endpoint) fails for that file.
  - **Recommended target for the "≥ 2 callers + ≥ 1 endpoint" PR:**
    `getContext` in `server/src/modules/_shared/context.ts`, imported by all
    12 `routes.ts` files; 9 of them (agents, conventions, polling, pulls,
    repos, reviews, settings, skills, workspace) contain at least one
    `app.<verb>('/path'` on one line, which the per-line endpoint regex
    (`adapters/codeindex/extract.ts:186`) detects; `intent`, `repo-intel` and
    `smart-diff` put the path on the next line and yield none. List every
    other symbol declared in `context.ts`, because the facade treats **every**
    symbol declared in a changed file as changed.
  - **No-callers PR:** find a file in the indexed default branch whose every
    declared symbol has no importer and no cross-file reference (for example a
    test file under `server/test/` or a script), confirm it is not excluded by
    `EXCLUDED_DIRS` / `SUPPORTED_EXT` (`repo-intel/constants.ts:14-28`), and
    give the edit.
  - The user checks before recording: `GET /repos/<repoId>/index-state`
    returns `status: full` (the user runs the curl), each PR detail page was
    opened once so `pr_files` is filled, and the expected numbers.
- Module: docs
- Type: backend (research only)
- Skills to use: typescript-expert
- Owned paths: `docs/plans/blast-radius/test-prs.md`
- Depends-on: none
- Known gotchas: read-only search only; no git branch, no push, no PR, no
  curl. Choosing `_shared/context.ts` instead of `reviews/helpers.ts` is a
  deviation from D9's file and needs the user's yes (Open question Q1); write
  both and mark `context.ts` as the recommendation.
- Risk: low
- Acceptance: the file exists, names both target files with `file:line`
  evidence for every importer listed, lists the 9 route files with one line
  each that the regex matches, and contains the exact commands of U4.

### Phase 2 — Server domain, client data, MCP (parallel: T5, T6, T7)

#### T5 — Blast domain: constants, types, pure mapper and its tests
- Action: Create `server/src/modules/blast/{constants.ts,types.ts,helpers.ts}`
  as in Architecture changes (`indexVerdict`, `groupDownstream`,
  `blastSummary`, `toHistoryItems`, `toBlastRadius`). Create
  `server/test/blast-helpers.test.ts`:
  1. P2.3 "groups flat callers by viaSymbol into downstream": 2 symbols,
     5 callers across 3 files, `factsByFile` with endpoints in 2 files and a
     cron in 1 → exact `downstream` (callers, per-caller `endpoints`/`crons`,
     group `endpoints_affected`/`crons_affected` sorted and distinct).
  2. P2.5 "drops a caller that lives in the symbol's own file".
  3. D13/P3.5 "orders symbols by max caller rank, then caller count, then
     name", including the video's all-ranks-tie case and a symbol with no
     callers last.
  4. "summary counts symbols, callers, distinct endpoints and crons" →
     `"2 symbols · 5 callers · 4 endpoints · 2 crons"` for a fixture like the
     video's.
  5. D4 table test for `indexVerdict`: full / partial / failed / degraded with
     `degradedReason: 'repo_too_large'` / degraded with an unknown reason →
     `no_data`.
  6. P2.7 "the facade's own degraded reason wins over a clean index state".
  7. D5 `toHistoryItems`: `merged_at` from `updatedAt`, then `openedAt`, then
     `''`; `notes` is `''`.
  8. P2.2 every `toBlastRadius` output in this file parses with
     `BlastRadius.strict()`.
- Module: server / blast
- Type: backend
- Skills to use: onion-architecture, typescript-expert, zod
- Owned paths: `server/src/modules/blast/constants.ts`, `server/src/modules/blast/types.ts`, `server/src/modules/blast/helpers.ts`, `server/test/blast-helpers.test.ts`
- Depends-on: T1, T2
- Known gotchas: these files may not import a repository, service, routes, the
  container, or any sibling module, `repo-intel` included
  (`.dependency-cruiser.cjs:73-94`); declare the facade shapes structurally in
  `types.ts`. Contract types via `import type` from `@devdigest/shared`
  (values only in tests). No `Date.now()` in helpers.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exit 0, warnings stay at 169; `pnpm exec vitest run test/blast-helpers.test.ts`
  passes ≥ 8 tests;
  `grep -rn -e "repo-intel/" /Users/marie/WebstormProjects/dev-digest/server/src/modules/blast`
  prints no import line.

#### T6 — Client data hook and test fixture
- Action: Create `client/src/lib/hooks/blast.ts` (`blastKeys`,
  `useBlastRadius`, `useRefreshBlast`, as in Architecture changes) and
  `client/src/test/fixtures/blast.ts` with `makeCaller`, `makeDownstream`,
  `makeBlast(overrides)` — each a `.strict().parse` of the shared schema, like
  `client/src/test/fixtures/smart-diff.ts`. `makeBlast()` default = the video
  map: 2 symbols, 5 callers, 4 endpoints, 2 crons, `index_status: 'full'`,
  `degraded: false`, `reason: null`, `indexed_sha: 'a1b2c3d'`, one history item
  `#17`, limits 20/2. Add a case to `client/src/test/fixtures/fixtures.test.ts`
  only if that file checks every fixture module (read it first; otherwise
  leave it).
- Module: client / lib/hooks, test fixtures
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/blast.ts`, `client/src/test/fixtures/blast.ts`, `client/src/test/fixtures/fixtures.test.ts`
- Depends-on: T1
- Known gotchas: only `import type` from `@devdigest/shared` in `src/lib/**`
  — a value import 500s every page while typecheck stays green
  (`client/INSIGHTS.md` 2026-11-27); `src/lib/shared-imports.test.ts` checks
  it; fixtures are the one place allowed value imports. Query keys only from
  the key factory. No `retry: false` / `staleTime` tuning: no model call
  behind this route, unlike `useIntent`.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exit 0,
  ≥ 530 tests, `shared-imports.test.ts` green.

#### T7 — MCP: real `devdigest_get_blast_radius`
- Action:
  - `mcp-server/src/core/ports.ts`: add
    `getBlastRadius(pullId: string): Promise<BlastRadius>` (`import type`).
  - `mcp-server/src/http/client.ts`: implement it as
    `this.get<BlastRadius>(\`/pulls/${encodeURIComponent(pullId)}/blast\`)`.
  - `mcp-server/src/format.ts`: `withToolErrors(apiUrl, fn, opts?: { notFound?: string })`;
    on an `ApiError` 404 with `opts.notFound`, return that text instead of the
    agent-oriented one (`format.ts:115-116`). Other tools keep calling it
    without `opts` (unchanged).
  - `mcp-server/src/tools/get-blast-radius.ts`:
    `registerGetBlastRadius(server, api, apiUrl)`; title "Get blast radius";
    description (when to call): "Get the blast radius of a pull request from
    the DevDigest code index: changed symbols, their callers as file:line, the
    HTTP endpoints and crons in those callers' files, and prior PRs touching
    the same files. Call it before judging how risky a change is to merge; it
    reads a precomputed index, calls no model, and says `degraded` with a
    reason when the index is incomplete."; inputs `repo` (required string,
    trimmed, "Repository name or owner/name, e.g. 'octocat/hello'") and `pr`
    (required positive int, "Pull request number"); `resolvePullId(api, repo, pr)`;
    a resolve error → `toolError(error)`; else `toolOk(blast)` — the route
    body unchanged (D1, D8). `outputSchema`: a local Zod shape written with the
    package's own `zod`, mirroring `BlastRadius` field by field, plus a
    compile-time check that its `z.infer` and `BlastRadius` are assignable both
    ways, so a drift fails `pnpm typecheck`. Annotations `readOnlyHint: true`,
    `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true`
    (as the other read tools). `notFound` text: "DevDigest has no pull request
    #<pr> in <repo>. Pass repo as owner/name and a PR number DevDigest lists
    (open the repo in DevDigest to sync its PRs), then retry."
  - `mcp-server/src/index.ts`: `registerGetBlastRadius(server, api, config.apiUrl)`;
    extend `INSTRUCTIONS` with "…, and read a PR's blast radius (callers,
    endpoints, crons, prior PRs) from the code index."
  - `mcp-server/README.md`: replace the stub description of the tool with the
    real one (inputs, output fields, what `degraded` means, an example call).
- Module: mcp-server
- Type: backend
- Skills to use: zod, typescript-expert, security
- Owned paths: `mcp-server/src/core/ports.ts`, `mcp-server/src/http/client.ts`, `mcp-server/src/format.ts`, `mcp-server/src/tools/get-blast-radius.ts`, `mcp-server/src/index.ts`, `mcp-server/README.md`
- Depends-on: T1
- Known gotchas: never write to stdout (`mcp-server/AGENTS.md`); no tsconfig
  `paths` entry for `zod/*` (tsc OOM, `mcp-server/INSIGHTS.md`); do not import
  a Zod **value** from `@devdigest/shared` for `outputSchema`: it resolves
  `zod` from `server/node_modules`, a second Zod next to the SDK's — type
  import only. The tool name stays `devdigest_get_blast_radius` (D8). Do not
  call any tool against the live API. Design notes for MCP tools:
  `docs/plans/devdigest-mcp.md`.
- Risk: medium (the SDK rejects a `structuredContent` that does not match
  `outputSchema`; the two-way type check prevents drift)
- Acceptance: `cd mcp-server && pnpm typecheck && pnpm lint` exit 0;
  `grep -n -e not_implemented -e STUB /Users/marie/WebstormProjects/dev-digest/mcp-server/src/tools/get-blast-radius.ts`
  prints nothing; `grep -n readOnlyHint` on that file prints
  `readOnlyHint: true`. The live check in Inspector and Claude Code is user
  step U6.

### Phase 3 — Server route, client parts (parallel: T8, T9, T10)

#### T8 — Blast repository, service, route and registration
- Action: Create `server/src/modules/blast/{repository.ts,service.ts,routes.ts}`
  as in Architecture changes, and register `blast` in
  `server/src/modules/index.ts` (import + entry after `smartDiff`; update the
  registry comment that still lists "blast" as a later milestone).
- Module: server / blast
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security
- Owned paths: `server/src/modules/blast/repository.ts`, `server/src/modules/blast/service.ts`, `server/src/modules/blast/routes.ts`, `server/src/modules/index.ts`
- Depends-on: T5
- Known gotchas:
  - Every query scopes by `workspace_id` (`server/AGENTS.md`); `pr_files` has
    none, so join `pull_requests` (`smart-diff/repository.ts:22-34`). The repo
    id comes from the PR row, already workspace-checked, before it reaches the
    workspace-agnostic facade (`server/AGENTS.md`: an id is resolved inside the
    caller's workspace first).
  - Parameterised Drizzle only (`inArray`, `ne`, `sql` template);
    `array_agg` via `sql<string[]>` with `DISTINCT`.
  - `desc()` is plain `DESC` = `NULLS FIRST` in Postgres; write
    ``sql`coalesce(...) desc nulls last` `` (`server/INSIGHTS.md` 2026-11-29).
  - Errors extend `AppError` (`NotFoundError`); services receive the
    `Container` (accepted deviations, `server/AGENTS.md`).
  - A repository returns `types.ts` types, never `$inferSelect`.
  - Saved server files restart a running `pnpm dev` (`tsx watch`) and the boot
    reaper fails a running review (`server/INSIGHTS.md` 2026-11-27): say in
    the report that `server/src` was touched.
  - Keep `'/pulls/:id/blast'` on the `app.get(` line (endpoint regex).
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch` exit
  0, warnings stay at 169, no dependency violation;
  `grep -rn -i -e llm -e openai -e anthropic /Users/marie/WebstormProjects/dev-digest/server/src/modules/blast`
  prints nothing (P2.4);
  `grep -rn -e codeIndex -e sourceParser -e readClone /Users/marie/WebstormProjects/dev-digest/server/src/modules/blast`
  prints nothing (P2.1, D12); the unit lane
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` stays green.

#### T9 — Card parts: summary, tree, index notice, prior PRs
- Action: Under
  `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/`
  create these component folders (each `Name.tsx`, `index.ts`, `styles.ts`, and
  a `Name.test.tsx`):
  - `BlastSummary/` props `{ blast }`: four chips with icons — `Code`
    symbols, `CornerDownRight` callers (grey), `Globe` endpoints (accent),
    `Clock` cron/jobs (`--warn`) — numbers from `blastStats(blast)` in
    `BlastSummary/helpers.ts` (the same rule as the server's `blastSummary`:
    groups, Σ callers, distinct endpoints, distinct crons); under them the
    `summary` string in muted text; when `limits.max_callers_per_symbol > 0`,
    `t("limits", { count })` as the `title` of the callers chip (P2.6: from the
    response, not hard-coded).
  - `BlastTree/` props `{ downstream, changedSymbols, linkFor }` with nested
    `BlastSymbolRow/` props `{ impact, symbol, open, onToggle, linkFor }`. One
    row per downstream group in server order (P3.5): a `<button aria-expanded>`
    with chevron, `Code` icon, bold mono name with `()` when the symbol kind is
    `function` or `method`, right-aligned `t("callerCount", { count })`. Open
    state in `BlastTree` (`useState`, first symbol open, D7). Expanded body:
    callers as
    `↳ <a href={linkFor(file,line)} target="_blank" rel="noopener noreferrer" aria-label={t("callerLink",…)}>file:line</a>`
    + caller name; then a row of endpoint chips (`Globe`, accent); then a
    separate row of cron chips (`Clock`, warn) (P3.4). `linkFor` returns
    `undefined` when there is no repo name or sha; the row then renders plain
    text.
  - `BlastIndexNotice/` props `{ reason, onResync, resyncing }`: `Badge`
    (`--warn` / `--warn-bg`) `t("index.badge")` with the reason label
    `t(\`index.reason.${reason}\`)` beside it, and a
    `Button kind="secondary" size="sm" icon="RefreshCw"` `t("index.resync")`
    with `loading={resyncing}` (P1.6, P2.7, P3.6). Also export a small
    `ShaHint` part from this folder (props `{ indexedSha, headSha }`,
    `t("shaHint", …)` with 7-char shas) for D11.
  - `PriorPrsAccordion/` props `{ history }`: a `<button aria-expanded>` row
    with `History` icon, `t("history.title")`, the count and a chevron;
    collapsed by default; rows `#{pr_number} {title}` + relative date of
    `merged_at` (omitted when `''`) + `t("history.overlap", { count })`; an
    empty list → `t("history.empty")`.
  Tests (RTL, `fireEvent`, `NextIntlClientProvider` with the real
  `blast.json`, data from `makeBlast`): summary chips show 2 / 5 / 4 / 2 and the
  summary line; the first symbol is open, clicking the second opens it, and a
  caller link has the exact `githubBlobUrl` href with the indexed sha (P1.5);
  endpoints and crons render in separate rows; the notice shows the
  `index_partial` label and calls `onResync` on click; the accordion starts
  collapsed, opens on click and lists `#17`.
- Module: client / PR page Overview
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastSummary/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastTree/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastIndexNotice/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/PriorPrsAccordion/**`
- Depends-on: T3, T6
- Known gotchas:
  - Do not create `BlastRadiusCard/index.ts`, `BlastRadiusCard.tsx`,
    `helpers.ts`, `constants.ts` or `styles.ts` at the card level: T12 owns
    them. Pure logic stays in each part's own `helpers.ts`.
  - Styling is co-located `styles.ts` objects passed to `style=`
    (`client/INSIGHTS.md` 2026-11-21); UI from the `@devdigest/ui` barrel only.
  - `useFormatter().relativeTime` needs `useNow({ updateInterval })` and a
    clamp to `now` (`client/INSIGHTS.md` 2026-11-28); a test freezes `Date`
    with `vi.useFakeTimers({ toFake: ["Date"] })`.
  - A `title` on a disabled button shows no tooltip: wrap it in a `<span>`.
  - Link `href` only from `githubBlobUrl` (fixed https host, encoded path);
    `file` and `line` come from the index.
  - Each component ≤ 150 lines, cognitive complexity ≤ 15, named React
    imports (Biome, `client/AGENTS.md`); no index keys
    (`key={\`${file}:${line}:${name}\`}`).
  - A `<div role="group">` fails Biome; use `<fieldset>` if a group is needed
    (`client/INSIGHTS.md` 2026-11-29).
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exit 0,
  no new lint error, warnings ≤ 129, the four new test files pass.

#### T10 — Graph view and full-screen modal
- Action: Under `BlastRadiusCard/` create:
  - `BlastGraph/BlastGraph.tsx` props `{ blast, height? }`: an inline SVG
    (`role="img"`, `aria-label={t("graph.ariaLabel")}`) with four columns and
    counted headers `t("graph.column.symbols", { count })` (symbols in the
    accent purple, callers grey, endpoints green, crons `--warn`); symbol nodes
    `name()`, caller nodes `name` + `basename:line`, endpoint nodes
    `METHOD /path`, cron nodes the raw expression; cubic bezier edges symbol →
    caller, caller → endpoint (from the caller's own `endpoints`), caller →
    cron (from the caller's own `crons`, drawn straight to the cron column); a
    legend (`graph.legend.*`). Native tooltips via `<title>`: symbol
    `name (kind) — file`, caller `name — file:line`, endpoint/cron its label.
    No callers → `t("graph.empty")`.
  - `BlastGraph/helpers.ts` (pure, tested in `BlastGraph/helpers.test.ts`):
    `buildGraph(blast)` → `{ nodes, edges }` with stable ids
    (`sym:<name>`, `call:<file>:<line>:<name>`, `ep:<label>`, `cron:<label>`;
    callers deduped across groups), column positions and bezier paths;
    `highlightFor(graph, hoveredId)` → the node and edge ids that stay bright:
    a symbol → its callers and their endpoints/crons; an endpoint or cron →
    the callers that reach it and their symbols; a caller → nothing dims.
  - `BlastGraph/hooks/useGraphHover.ts`: hovered id state with enter/leave
    handlers for symbol, endpoint and cron nodes only. Unhovered edges grey,
    highlighted edges accent; the rest dims while something is hovered.
  - `BlastGraphModal/` props `{ blast, onClose }`: the UI kit `Modal` with
    `width={1400}` (its `maxWidth: 100%` and `maxHeight: 92%` make it fill the
    screen), `title={t("graph.title")}`, the `BlastGraph` at full height, and
    an Escape-key listener (cleaned up) that calls `onClose`.
  Tests: `BlastGraph/helpers.test.ts` (graph from `makeBlast`: 2 + 5 + 4 + 2
  nodes; hovering a symbol keeps only its downstream; hovering a cron keeps
  its upstream; hovering a caller dims nothing); `BlastGraph.test.tsx`
  (columns render with counts; `mouseEnter` on a symbol node marks an
  unrelated caller dimmed through an attribute the component sets, such as
  `data-dimmed="true"`, not a CSS class); `BlastGraphModal.test.tsx` (renders
  the dialog; Escape and the × button call `onClose`).
- Module: client / PR page Overview
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library, typescript-expert
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastGraph/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastGraphModal/**`
- Depends-on: T3, T6
- Known gotchas: no chart or graph library (no install); hand-written SVG. The
  `Modal` renders `IconBtn icon="X" label="Close"` itself
  (`vendor/ui/kit/Modal.tsx:58`); do not edit `src/vendor/ui`. Text on a
  colored fill uses `var(--bg-primary)` (`client/INSIGHTS.md` 2026-11-21).
  Hover handlers on SVG `<g>` trip `noStaticElementInteractions`: give the
  element a fitting role or one `biome-ignore` line with a reason
  (`client/INSIGHTS.md` 2026-11-22 item 3). Each component ≤ 150 lines;
  geometry lives in `helpers.ts`.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exit 0,
  no new lint error, warnings ≤ 129, the three new test files pass.

### Phase 4 — Route tests, the card and the Overview layout (parallel: T11, T12)

#### T11 — Server tests: service unit test and route integration test
- Action:
  - `server/test/blast-service.test.ts` (hermetic, no DB): build
    `new BlastService({ db: {}, repoIntel: fake } as never)` and patch its
    `repo` (`findPull`, `listChangedFiles`, `listPriorPulls`) as
    `repo-intel-facade-degraded.test.ts:32-39` does. Cases:
    1. P2.1 "logs that the blast came from the index": a recording `Logger`
       receives exactly one `info` whose message contains
       `read from repo-intel index` and whose object has
       `source: 'repo-intel-index'`, `reparsed: false`, `indexStatus: 'full'`.
    2. D12 "calls getBlastRadius once, with allowFallback false" (spy).
    3. D4 "a partial index is degraded with index_partial"; "a failed index is
       degraded with index_failed".
    4. "a throwing facade gives a degraded read_error result and a warn log";
       "a throwing getIndexState degrades the same way".
    5. P2.4 "never touches an LLM or the clone": the fake container has `llm`,
       `codeIndex` and `sourceParser` getters that throw.
  - `server/test/blast.it.test.ts` (Testcontainers, pattern of
    `smart-diff.it.test.ts`): `buildApp` with
    `overrides: { github: new MockGitHubClient({ pulls: [] }), repoIntel: fakeRepoIntel }`
    (`ContainerOverrides.repoIntel`, `container.ts:64`). Seed a repo, a PR with
    `pr_files`, two older PRs of the same repo overlapping one file (one with
    `updated_at` null), one PR of another repo with the same path, and one PR
    in a second workspace. Cases:
    1. P2.2 the 200 body parses with `BlastRadius.strict()`; downstream groups,
       per-group endpoints and crons as the fake's `factsByFile` says; the
       self-file caller is absent (P2.5).
    2. D5 `history` lists only the same-repo, same-workspace overlapping PRs,
       not the PR itself, newest first, `files_overlap` correct, `notes: ''`.
    3. D4 index `degraded` → `degraded: true`, `reason: 'no_data'`, empty
       downstream, and the fake's `getBlastRadius` received
       `{ allowFallback: false }`.
    4. The facade throws → 200, `reason: 'read_error'`.
    5. Another workspace's PR id → 404 `not_found`; an unknown uuid → 404.
- Module: server / blast tests
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert
- Owned paths: `server/test/blast-service.test.ts`, `server/test/blast.it.test.ts`
- Depends-on: T8
- Known gotchas: a DB test must be `*.it.test.ts`; it self-skips without
  Docker (`TESTING.md`). Name fixtures so they cannot collide with seed data
  (`server/INSIGHTS.md` 2026-11-27). Date fixture rows in the past
  (`2020-01-01`) where order matters (`server/INSIGHTS.md` 2026-11-28). The
  unit test builds the service directly, not the app (`buildApp` without `db`
  connects to a refused port on purpose, `server/INSIGHTS.md` 2026-11-28).
  Container literals miss getters at run time while typecheck passes
  (`server/INSIGHTS.md` 2026-11-27): make the fake complete for what the
  service touches. If Docker is not available to the agent, say so; the user
  runs the lane (U2). A `test-writer` agent may run this task.
- Risk: medium
- Acceptance: `cd server && pnpm exec vitest run test/blast-service.test.ts`
  passes ≥ 7 tests; `pnpm exec vitest run blast.it.test` passes ≥ 5 tests, or
  the report quotes the skip and U2 runs it; `pnpm lint` warnings stay at 169
  (use a `firstRow` helper like `smart-diff.it.test.ts:25` instead of `!`).

#### T12 — Card container, Overview two-column layout, wiring
- Action:
  - `BlastRadiusCard/BlastRadiusCard.tsx` props
    `{ prId, repoId, repoFullName, headSha }`: `useBlastRadius(prId)`;
    `Skeleton` while loading; `ErrorState` (`t("loadError")`, retry) on error
    without data; `Card` with `SectionLabel` (an icon the barrel has, e.g.
    `Workflow`) `t("title")` and, on the right, `ViewToggle` and, in graph
    view, a `Button`/`IconBtn` `t("expandGraph")` that opens
    `BlastGraphModal`. Body: `BlastSummary`; `BlastIndexNotice` when
    `blast.degraded`; `ShaHint` when `indexed_sha && headSha && indexed_sha !== headSha`
    (D11); when `showNoDownstream(blast)` (not degraded, `index_status === "full"`,
    Σ callers = 0) → `t("noDownstream", { count: downstream.length })`
    (P1.6, D4); otherwise `BlastTree` or `BlastGraph` by `?blast=`
    (`useQueryParams`); then `PriorPrsAccordion`. `linkFor(file, line)` =
    `githubBlobUrl(repoFullName, blast.indexed_sha ?? headSha, file, line)` or
    `undefined` (P1.5, D11).
  - `BlastRadiusCard/ViewToggle/` — `<fieldset aria-label={t("viewToggle")}>`
    with two buttons `t("view.tree")` / `t("view.graph")` and `aria-pressed`
    (pattern `DiffTab/OrderToggle`).
  - `BlastRadiusCard/hooks/useBlastResync.ts`: `useResyncRepoIntel(repoId)`;
    after a successful start, poll `useRepoIntelStatus(repoId, polling)` until
    `updatedAt` or `lastIndexedSha` differs from the value seen at the start
    (or `RESYNC_POLL_TIMEOUT_MS` from `constants.ts` passes), then call
    `useRefreshBlast(prId)()` and stop polling. Returns `{ resync, resyncing }`.
  - `BlastRadiusCard/{index.ts,styles.ts,helpers.ts,helpers.test.ts,constants.ts}`:
    `helpers.ts` holds `totalCallers`, `showNoDownstream`, `linkFactory`;
    `constants.ts` holds `VIEW_PARAM = "blast"`, `RESYNC_POLL_TIMEOUT_MS`.
  - `OverviewTab/OverviewTab.tsx` + `styles.ts`: props add `repoId`,
    `repoFullName`, `headSha`; render a grid row
    (`display: grid; gridTemplateColumns: repeat(auto-fit, minmax(420px, 1fr)); gap; alignItems: stretch`)
    with `IntentCard` then `BlastRadiusCard`, then the description as today
    (P1.1; placement as in the video and the design's `BriefCard`).
  - `PrDetailView/PrDetailView.tsx:80`: pass `repoId`, `repoFullName`,
    `headSha={pr.head_sha}` to `OverviewTab`.
  - Tests: `BlastRadiusCard.test.tsx` (mock `@/lib/hooks/blast` and
    `@/lib/hooks/repo-intel` with `vi.hoisted` spies, `client/INSIGHTS.md`
    2026-11-21; query params as `DiffTab.test.tsx` handles them): (1) full
    index with callers → summary, tree, caller link href with the indexed sha,
    prior PRs accordion; switching to Graph sets `?blast=graph` and renders
    the graph; the expand button opens the modal; (2) full index, zero callers
    → the `noDownstream` text and no badge (P1.6); (3)
    `degraded: true, reason: "index_partial"` → badge with the partial label,
    Resync calls the mutation (P3.6); (4) error → `ErrorState` with retry;
    (5) `indexed_sha !== headSha` → the sha hint. `helpers.test.ts` for
    `showNoDownstream` (only when `full` and not degraded).
- Module: client / PR page Overview
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices, react-testing-library, typescript-expert
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastRadiusCard.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastRadiusCard.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/index.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/styles.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/helpers.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/helpers.test.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/constants.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/hooks/useBlastResync.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/ViewToggle/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/styles.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx`
- Depends-on: T9, T10
- Known gotchas: a tab reads its data with hooks itself (`client/AGENTS.md`):
  the card calls `useBlastRadius`; do not load blast in `PrDetailView`. The
  effect in `useBlastResync` synchronises with an external system (the index
  job) and cleans up its timer; no derived state in `useState`. A
  `biome-ignore` for exhaustive deps goes directly above the hook call
  (`client/INSIGHTS.md` 2026-11-27). The global `MutationCache` already toasts
  a failed resync; no own toast (`client/INSIGHTS.md` 2026-11-28). After a
  failed re-read TanStack keeps stale `data` next to `error`: check the error
  only when there is no data, as `IntentCard` does.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exit 0,
  no new lint error, warnings ≤ 129, tests ≥ 530 + the new ones; the five
  `BlastRadiusCard.test.tsx` scenarios pass. The visual check in the running
  app is user step U5.

### Phase 5 — Docs, insights, demo scenario (sequential)

#### T13 — Docs, INSIGHTS and the demo scenario
- Action:
  - `server/README.md`: add `GET /pulls/:id/blast` to the API map and the
    route list (what it reads, `degraded`/`reason` values, `limits`,
    `indexed_sha`, the `history` source, "no model, no re-parse"); update the
    `<!-- updated from: … -->` line.
  - `docs/demos/feat-l04-homework.md` in the `demo-video` format of
    `docs/demos/feat-l04-lab.md`: setup (stack running, index `full` checked by
    the user, test PRs from `docs/plans/blast-radius/test-prs.md`), one
    1–3 min video with captions for LMS steps 1–7: (1) Overview → Blast radius
    summary; (2) a symbol's callers and endpoints; (3) open one or two callers
    — they use the changed function; (4) click `file:line` → the GitHub line;
    (5) the no-callers PR and the incomplete-index state (name a repo or PR
    whose index is partial/degraded; no data deletion); (6) Claude Code: ask
    for the impact map of the same PR → the same numbers; (7) one sentence why
    no model and no re-parse. Plus Prior PRs expanded and the Graph with hover
    (as the example video); Inspector `devdigest_get_blast_radius` optional.
    Mark data-changing steps (Resync enqueues a job) as needing the user's
    approval; mark the Claude Code part "Not filmed by the skill — screen
    recording".
  - Append (never rewrite; anchored edits; skill `engineering-insights`):
    `server/INSIGHTS.md` (blast reads only the index with
    `allowFallback: false`; the per-line endpoint regex misses a multi-line
    `app.get(`, so keep the path on the same line);
    `server/src/modules/repo-intel/INSIGHTS.md` (the cap was global, now per
    symbol; `partial` returns `degraded: false` with possibly zero callers, so
    consumers read `getIndexState`); `client/INSIGHTS.md` (only what the build
    taught); `mcp-server/INSIGHTS.md` (local output schema instead of a shared
    Zod value; tool-specific 404 text).
- Module: docs
- Type: backend
- Skills to use: engineering-insights, mermaid-diagram
- Owned paths: `server/README.md`, `docs/demos/feat-l04-homework.md`, `server/INSIGHTS.md`, `server/src/modules/repo-intel/INSIGHTS.md`, `client/INSIGHTS.md`, `mcp-server/INSIGHTS.md`
- Depends-on: T4, T7, T11, T12
- Known gotchas: every claim must match the code as built (read the files, not
  this plan). INSIGHTS entries need `file:line` evidence and the dated format.
  `.md` only. A `doc-writer` agent may run this task.
- Risk: low
- Acceptance: `grep -n "/pulls/:id/blast" /Users/marie/WebstormProjects/dev-digest/server/README.md`
  prints ≥ 2 lines; the demo file has numbered steps for LMS 1–7, each with a
  `Caption:` line; each INSIGHTS file gained ≥ 1 dated entry and
  `git diff` on them shows only added lines.

### Phase 6 — Review (T14a ∥ T14b)

#### T14 — architecture-reviewer ∥ plan-verifier
- Action: The main session starts both read-only agents at once on the diff of
  `feat/l04-homework` against `main`:
  - T14a `architecture-reviewer`: inward-only imports, no sibling-module import
    from `blast/`, facade-only access to repo-intel, table ownership (blast
    writes nothing), contract use, client import direction, type-only shared
    imports.
  - T14b `plan-verifier`: a traceability matrix of this plan and of
    `docs/plans/blast-radius/hw-requirements.md` (P1.1–P3.7, process, D1–D13)
    with `file:line` evidence.
  A finding that cites a broken rule or an unmet requirement goes back to one
  implementer with the owning task's paths; the same reviewer re-checks the
  fix. Other notes are reported, not chased.
- Module: all touched
- Type: backend + ui (review)
- Skills to use: the reviewers load their own (onion-architecture, frontend-architecture)
- Owned paths: none (read-only)
- Depends-on: T13
- Known gotchas: the reviewers must not open the live app either (the brief
  above).
- Risk: low
- Acceptance: both reports returned; every CRITICAL/HIGH item fixed or
  explicitly accepted by the user; the final checks of "Testing strategy"
  quoted green.

### User and main-session steps (not implementer work)

- U1 — The user runs `/pr-self-review` (only the user can start it). The main
  session relays a block and never adds an override.
- U2 — If Docker was unavailable to the agents, the user runs
  `cd server && pnpm exec vitest run .it.test` and pastes the output.
- U3 — The main session commits by path on `feat/l04-homework` (own files
  only, conventional commits), after the user reviewed the diff.
- U4 — Test PRs (D9) in the fork, from `docs/plans/blast-radius/test-prs.md`:
  two branches cut from `main` with a one-function edit each, pushed, two PRs
  opened in `MarinaKam/dev-digest`. Demo fixtures, never merged. Depends on
  the user's answer to Q1.
- U5 — The user, in the running app: sync the repo's PRs, open each test PR
  once (fills `pr_files`), run
  `curl http://localhost:3001/repos/<repoId>/index-state` and check
  `status: full`; on Overview: ≥ 2 callers and ≥ 1 endpoint on the first test
  PR (P1.4), the no-callers text on the second, a click on `file:line` opens
  that GitHub line (P1.5); the API log shows
  `blast radius read from the ready index (no re-parse)` with
  `source: 'repo-intel-index'` and `reparsed: false` (P2.1).
- U6 — The user asks Claude Code for the impact map of the same PR through
  `devdigest_get_blast_radius` and compares the numbers (P1.7); optionally
  `cd mcp-server && pnpm inspect`.
- U7 — The user records the 1–3 min video with
  `docs/demos/feat-l04-homework.md` (P1.8); the link goes first in
  "Screenshots / Demo", on its own line.
- U8 — Before the push:
  `node .claude/skills/pr-self-review/scripts/pr-cost.mjs` for "Cost of this
  PR".
- U9 — The main session opens the PR in the fork
  (`gh pr create --repo MarinaKam/dev-digest --base main`) with every section
  of `.github/pull_request_template.md`, the homework checklist (asked from the
  user if not given), "which subagent did what" (P2.9: planner wrote this
  plan; implementer instances T1–T13; test-writer / doc-writer if used for
  T11 / T13; architecture-reviewer and plan-verifier in T14), the decision log
  D1–D13, and "Not done / known limits" from "Out of scope" below.

## Baseline

Checks run by the planner on 2026-12-01, branch `feat/l04-homework`, before
any change:

| Package | Command | Result |
|---|---|---|
| server | `pnpm typecheck` | exit 0, no output |
| server | `pnpm lint` | 0 errors, **169 warnings, 2 infos** |
| server | `pnpm lint:arch` | `no dependency violations found (204 modules, 540 dependencies cruised)` |
| server | `pnpm exec vitest run --exclude '**/*.it.test.ts'` | **38 files, 421 tests passed** |
| server | `pnpm exec vitest run .it.test` | not run by the planner (Docker is not reachable from this agent); run in T11 or U2 |
| client | `pnpm typecheck` | exit 0 |
| client | `pnpm lint` | 0 errors, **129 warnings, 12 infos** |
| client | `pnpm test` | **77 files, 530 tests passed** (the smoke test prints a known chart width warning on stderr) |
| mcp-server | `pnpm typecheck` | exit 0 |
| mcp-server | `pnpm lint` | `Checked 20 files in 23ms. No fixes applied.` |

Baseline, do not fix: the `vendor/shared` drift in `eval-ci.ts` and
`productionize.ts` (`diff -r server/src/vendor/shared client/src/vendor/shared`);
the existing lint warnings; other sessions' uncommitted files listed in the
hard rules.

## Testing strategy

From root `AGENTS.md` "Verify a change", per package touched:

- server (T1, T2, T5, T8, T11):
  `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`;
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` (unit);
  `pnpm exec vitest run .it.test` (integration, Docker; a route and a query
  changed, so it is required — U2 if the agents cannot). repo-intel:
  `pnpm exec vitest run --exclude '**/*.it.test.ts' repo-intel indexer` and
  `pnpm exec vitest run repo-intel-symbol-clamp.it.test`. Hand check from
  `server/INSIGHTS.md` 2026-11-27: `$inferSelect` appears only in
  `repository.ts` files.
- shared contracts (T1): server typecheck + `cd client && pnpm typecheck` +
  `cd mcp-server && pnpm typecheck`; both `diff` commands print nothing.
- client (T3, T6, T9, T10, T12): `cd client && pnpm typecheck && pnpm lint && pnpm test`;
  then the running app after a tab reload (user step U5).
- mcp-server (T7): `cd mcp-server && pnpm typecheck && pnpm lint`; manual
  `pnpm inspect` and Claude Code (U6). The package has no unit tests.
- No change in `reviewer-core/` or `e2e/`.

## Risks & mitigations

- R-1 (P1.4, high): **`reviews/helpers.ts` cannot satisfy "≥ 1 endpoint".**
  Its functions are imported only by non-route files, blast is one hop (D3),
  and endpoints are attributed per caller file. Mitigation: T4 recommends
  `getContext` in `server/src/modules/_shared/context.ts` (12 route importers,
  9 with detectable endpoints); the user decides (Q1).
- R-2 (P1.4, medium): the endpoint regex is per line (`extract.ts:186`), so a
  route written as `app.get(` + newline + `'/path'` is invisible (`intent`,
  `repo-intel`, `smart-diff` today). Fixing the extractor (and reindexing) is
  out of scope; listed as a limit. The new blast route keeps its path on one
  line.
- R-3 (medium): `pr_files` is filled only when the PR detail was fetched, so a
  PR never opened in the UI has no changed files: the map is empty and not
  degraded, also through MCP. Mitigation: U5 opens each test PR first; listed
  in "Not done".
- R-4 (low): when the facade throws, the response cannot carry the real
  `limits`; it sends 0/0 (`UNKNOWN_LIMITS`) and the UI hides the limits hint.
  P2.6 concerns the normal path.
- R-5 (low): a resync finishing between `getIndexState` and the facade's own
  state read can make the verdict say `full` while the facade answers
  degraded; the facade's `degraded`/`reason` then reaches the response
  (`toBlastRadius`), and `allowFallback: false` still prevents a re-parse.
- R-6 (medium): the contract edit goes beyond D1's literal list
  (`BlastCaller.endpoints/crons`, `indexed_sha`). Mitigation: the callout;
  nothing outside `vendor/shared` and one test uses these schemas; the
  mcp-server typecheck guards its mirror (Q2).
- R-7 (low): MCP structured output validation fails if the local
  `outputSchema` drifts from the contract. Mitigation: the two-way type check
  in T7.
- R-8 (low): saving server files while the user runs a review in the dev app
  restarts the API and fails that run (`server/INSIGHTS.md` 2026-11-27).
  Implementers report when they touched `server/src`.
- R-9 (low): the example video's tool returns the raw facade shape; ours
  returns the contract (D1, D8). Listed as a known difference.

## Amendments after implementation

Where the code differs from the text above, the code wins:

- **D7a (2026-12-01), design look.** The card follows the design prototype: one
  stats row (icon, number, label) with the `Tree | Graph` segmented control on
  the right, and no separate `summary` line in the card (the string stays in the
  route and MCP response). Prior PRs is a bordered accordion with a timeline,
  `#n` and title, author and date, and "Overlaps:" with the shared files
  (`docs/plans/blast-radius/hw-requirements.md`, D7a).
- **640 px scroll.** Overview cards are capped at 640 px; the header stays and
  the card body scrolls (`_components/scrollableCard.ts`).
- **Graph.** It scrolls horizontally (the SVG has a minimum width of 900 px) and
  renders the column headers, the legend and the text "No downstream callers to
  graph." when there are 0 callers (`BlastGraph.tsx`).
- **Labels.** `stat.crons` is "cron" per the design (`client/messages/en/blast.json`).
- **Log line.** The message is `blast radius read from the ready index (no re-parse)`
  with the fields `source: 'repo-intel-index'` and `reparsed: false`, not the
  `blast: read from repo-intel index (no re-parse)` text of the service sketch
  above; field names are `snake_case` (`pr_id`, `repo_id`, `index_status`).
- **No stored files.** A PR with no stored changed files returns an empty map
  that is not degraded when the index is `full`.

## Out of scope / Not done (goes to the PR's "Not done / known limits")

- D3: blast is one hop; `bfs_depth` (2) is only reported in `limits`.
- D5: `merged_at` is filled from `updated_at` (then `opened_at`); there is no
  `merged_at` column. `notes` is empty. Prior PRs come from DevDigest's own
  tables, not GitHub, and include open PRs.
- Endpoint detection misses route registrations whose path is on the next
  line (R-2); no extractor change.
- A PR whose detail was never opened has no `pr_files`, so no map (R-3).
- The optional LLM text summary (P2.4 "one call") is not built; the feature
  makes no model call.
- No cache: the map is computed on each request (D1).
- No `server/specs/` file for this feature: the requirements live in
  `docs/plans/blast-radius/hw-requirements.md` and this plan.
- No change to the indexer, to `getCriticalPaths`, or to repo-intel's other
  facade methods.

## Open questions (default in brackets)

Resolved 2026-12-01: both defaults accepted (user: "делай как нужно"); recorded
as D9 (revised) and D14 in `docs/plans/blast-radius/hw-requirements.md`.

- Q1 — D9 names `server/src/modules/reviews/helpers.ts`, but none of its
  functions reaches an endpoint in one hop (R-1). Use `getContext` in
  `server/src/modules/_shared/context.ts` for the "≥ 2 callers + ≥ 1
  endpoint" test PR? [Yes, `getContext`; a `reviews/helpers.ts` PR only if the
  user wants a second, callers-only example.]
- Q2 — `BlastCaller` gains `endpoints`/`crons` so the graph can draw caller →
  endpoint and caller → cron edges as in the video (not in D1's list).
  [Yes, as specified in T1.]

## Red-flags check

- [x] Every requirement maps to a task: P1.1 T12 · P1.2 T5, T9 · P1.3 T5, T9 ·
  P1.4 T4, U4, U5 · P1.5 T9, T12 · P1.6 T5, T9, T12 · P1.7 T7, U6 · P1.8 U7,
  U9 · P2.1 T8, T11, U5 · P2.2 T1, T8, T11 · P2.3 T5 · P2.4 T8, T11 · P2.5 T2,
  T5, T11 · P2.6 T2, T5, T9 · P2.7 T5, T9, T12 · P2.8 T7 · P2.9 U9 · P3.1 T9 ·
  P3.2 T10, T12 · P3.3 T8, T9 · P3.4 T9, T10 · P3.5 T5 · P3.6 T9, T12 · P3.7
  T3 · process: pipeline T1–T14, module + route T8, mapping T5, degradation
  T5/T8, client hook T6, block on OverviewTab T12, MCP T7 · demo T13, U7 · D1
  T1 · D2 T2 · D3 T2 (not done) · D4 T5, T12 · D5 T8 · D6 T10, T12 · D7 T9,
  T12 · D8 T7 · D9 T4, U4 · D10 branch · D11 T1, T12 · D12 T2, T8 · D13 T5.
- [x] Dependencies form a DAG (no cycles): see the Task DAG.
- [x] Concurrent tasks have non-overlapping Owned paths (W1: contracts /
  repo-intel / blast.json / a docs file; W2: blast domain / client hook +
  fixtures / mcp-server; W3: blast infra + registry / four card parts / two
  graph parts; W4: two server test files / card root + Overview +
  PrDetailView).
- [x] Each hotspot file has one owner: `server/src/modules/index.ts` T8;
  `vendor/shared` + mirror T1; `client/messages/en/blast.json` T3;
  `container.ts` and `mocks.ts` untouched.
- [x] Every Acceptance is measurable (a command with an expected result, a
  named test, or a named user check).
- [x] Edits to existing shared contracts are called out (`BlastCaller`,
  `BlastRadius`, the block move, the `PrBrief` effect).
