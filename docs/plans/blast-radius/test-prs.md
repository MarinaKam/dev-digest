# Blast radius: test PRs (D9, task T4)

Two throw-away PRs in the fork `MarinaKam/dev-digest`, opened only to demo and
check the Blast radius block after the feature works. Neither is ever merged;
close them after the recording. All line numbers below were read from the
working tree at `624e374` (main) on 2026-12-01 and must be re-checked if
`server/src/modules/*/routes.ts` changes before recording.

| PR | Branch | Changed file | Shows |
|---|---|---|---|
| A (main) | `demo/blast-get-context` | `server/src/modules/_shared/context.ts` | callers + endpoints (P1.4, P1.5) |
| B (empty state) | `demo/blast-no-callers` | `server/src/platform/trace-builder.ts` | "no callers" text (P1.6) |

D9 originally named `reviews/helpers.ts`; that file cannot show an endpoint
(see "Why not reviews/helpers.ts" at the end), so PR A uses `getContext`.

## Before you record (you run these; agents never touch :3001)

1. The fork's `main` must contain the same code as local `main`
   (the index is built from the default branch of the fork). `git fetch origin`
   then `git log -1 --format=%h origin/main` should print `624e374` or newer.
2. Index ready: `curl http://localhost:3001/repos/<repoId>/index-state` must
   return `status: full` (`<repoId>` is in the PR URL `/repos/<repoId>/pulls/<n>`).
   If it is not `full`, trigger a resync from the Repos screen first.
3. Open each test PR's detail page once so `pr_files` is filled.

## PR A: change `getContext` (callers and endpoints)

**File:** `server/src/modules/_shared/context.ts`, function `getContext`
(lines 12-20). The file declares two symbols: `getContext` (function) and
`RequestContext` (interface). The facade treats every symbol declared in a
changed file as changed, so the map shows both; `RequestContext` is used only
inside this file, so it has no callers and appears as an empty symbol.
`getContext` is the one that matters.

**The edit** (behaviour-neutral body change, no signature change). Replace the
last line of the function body (line 19):

```ts
  return { workspaceId: workspace.id, userId: user.id };
```

with:

```ts
  const ctx = { workspaceId: workspace.id, userId: user.id };
  return ctx;
```

**Commands** (run from the repo root, working tree clean; you run them):

```bash
git fetch origin
git switch -c demo/blast-get-context origin/main
# make the edit above in server/src/modules/_shared/context.ts
git add server/src/modules/_shared/context.ts
git commit -m "chore: demo PR for blast radius, touch getContext"
git push -u origin demo/blast-get-context
gh pr create --repo MarinaKam/dev-digest --base main --head demo/blast-get-context \
  --title "demo: change getContext (blast radius test PR)" \
  --body "Test PR for the Blast radius block. Do not merge; closed after the demo."
```

Note: pushing and `gh pr create` pass through the project's pr-self-review
gate. The user decides about the gate; this doc does not bypass it. Then switch
back: `git switch feat/l04-homework`.

### Expected map for PR A

Verified by search: `getContext` is imported by exactly 12 files, all of them
`routes.ts`, and by nothing else in `server/src`, `server/test`, `client/src`
(the full list of importers below).

Caller call-sites of `getContext` (import lines are skipped by the indexer;
`file:line` of each call) and the endpoints the facade reads from the
**caller file's own facts**. Endpoints are detected only when the verb call and
the path string sit on the same line (`app.get('/x'`,
`server/src/adapters/codeindex/extract.ts:185-190`), so multi-line
`app.post(\n '/x'` registrations are not counted. Paths below were produced by
running that exact regex over each file.

| Caller file (all under `server/src/modules/`) | Call lines | Endpoints detected |
|---|---|---|
| `agents/routes.ts` | 75, 80, 87, 113, 121, 128, 138, 146, 156, 168, 175 (11) | GET /agents, GET /agents/:id, POST /agents, DELETE /agents/:id, GET /agents/:id/versions, GET /agents/:id/skills, GET /agents/:id/models, GET /providers/:id/models |
| `conventions/routes.ts` | 27, 35, 44, 53 (4) | GET /repos/:id/conventions |
| `intent/routes.ts` | 20, 32 (2) | none (path on the next line) |
| `polling/routes.ts` | 20 (1) | POST /repos/:id/poll |
| `pulls/routes.ts` | 29, 34, 45, 54 (4) | GET /repos/:id/pulls, GET /pulls/:id |
| `repo-intel/routes.ts` | 44, 54 (2) | none (path on the next line) |
| `repos/routes.ts` | 27, 34, 39, 44 (4) | POST /repos, GET /repos, POST /repos/:id/refresh, DELETE /repos/:id |
| `reviews/routes.ts` | 31, 52, 97, 103, 109, 116, 123, 131, 137, 146 (10) | GET /pulls/:id/runs/active, GET /pulls/:id/runs, DELETE /runs/:id, POST /runs/:id/cancel, GET /runs/:id/trace, GET /pulls/:id/reviews, DELETE /reviews/:id, POST /findings/:id/${action} (literal template text) |
| `settings/routes.ts` | 25, 32, 37 (3) | GET /settings, GET /settings/secrets-status, PUT /settings |
| `skills/routes.ts` | 25, 30, 35, 40, 45, 51, 60, 66 (8) | GET /skills, GET /skills/:id, POST /skills, PUT /skills/:id, DELETE /skills/:id, GET /skills/:id/versions, POST /skills/import/url/preview |
| `smart-diff/routes.ts` | 20 (1) | none (path on the next line) |
| `workspace/routes.ts` | 18 (1) | GET /workspace |

Totals: 12 caller files, 51 call-sites, 9 caller files with endpoints
(35 endpoints incl. the literal `${action}` one). That satisfies P1.4
(>= 2 callers and >= 1 endpoint) many times over.

What to expect in the UI:

- **The 20-callers-per-symbol cap applies.** `MAX_CALLERS_PER_SYMBOL = 20`
  (`server/src/modules/repo-intel/constants.ts:30`) and there are 51 call-sites,
  so if callers are counted per call-site the block shows 20 of them, not all
  51. The card shows the clamp only as the tooltip of the callers stat, "Up to
  20 callers per symbol, one hop" (`limits` in `client/messages/en/blast.json`);
  there is no "showing 20 of N" hint. Which 20 survive depends on rank order (D13) and is not
  predictable from this doc: check that every shown `file:line` is in the
  table above, not that the set is exactly the first 20. If callers are counted
  per file, all 12 files appear.
- Blast is one hop: only importers of the changed file are shown, no
  second-hop callers (`server/README.md`, `GET /pulls/:id/blast`, "Callers").
  Treat any caller not in the table as a bug to investigate.
- Open one or two callers in GitHub (P1.5), e.g.
  `server/src/modules/workspace/routes.ts` line 18 and
  `server/src/modules/polling/routes.ts` line 20: both really call
  `getContext(...)` on that line.
- The three callers without endpoints (`intent`, `repo-intel`, `smart-diff`)
  must show the caller but no endpoint rows; that is expected, not a bug.

## PR B: change a symbol with no callers (empty state)

**File:** `server/src/platform/trace-builder.ts`. It declares
`BuildTraceInput` (interface), `buildRunTrace` and `emptyPromptAssembly`.
Verified by search over `server/src`, `server/test`, `client/src`,
`reviewer-core`, `mcp-server`, `e2e`: no file imports `trace-builder`, and
`buildRunTrace`, `emptyPromptAssembly`, `BuildTraceInput` are referenced
nowhere except in this file (the copy under `server/clones/` is runtime data
and not part of the repo index). The file is `.ts`, is not under an excluded
directory (`repo-intel/constants.ts:14-28`), so it is indexed.

**The edit** (body change in `buildRunTrace`, no signature change). Replace
(line 37-38):

```ts
export function buildRunTrace(input: BuildTraceInput): RunTrace {
  const trace: RunTrace = {
```

with the same two lines plus one comment line in the body:

```ts
export function buildRunTrace(input: BuildTraceInput): RunTrace {
  // demo: blast radius, no-callers case
  const trace: RunTrace = {
```

**Commands:**

```bash
git fetch origin
git switch -c demo/blast-no-callers origin/main
# make the edit above in server/src/platform/trace-builder.ts
git add server/src/platform/trace-builder.ts
git commit -m "chore: demo PR for blast radius, touch buildRunTrace"
git push -u origin demo/blast-no-callers
gh pr create --repo MarinaKam/dev-digest --base main --head demo/blast-no-callers \
  --title "demo: change buildRunTrace (blast radius no-callers PR)" \
  --body "Test PR for the Blast radius empty state. Do not merge; closed after the demo."
git switch feat/l04-homework
```

**Expected map:** changed symbols `buildRunTrace`, `emptyPromptAssembly`,
`BuildTraceInput` (the facade lists every symbol declared in the file),
each with 0 callers and no endpoints. The block must show a clear
"no callers" text instead of an empty screen (P1.6), and the status must not
be an incomplete-index badge (index `full`). If the comment line alone does
not mark the symbol as changed (the facade matches hunks to symbol line
ranges, or treats all symbols of the file as changed, per the plan), the line
is inside `buildRunTrace`'s body so both interpretations hold.

## Incomplete-index state (P1.6, second half)

Not a PR of its own. With either PR open, make the index not `full` (for
example while a fresh index/resync is still running, or on a repo that was
never indexed) and reload the Overview tab: the block must show the badge with
the reason. How to provoke it safely is the user's call; this doc does not
touch the dev database.

## Why not `reviews/helpers.ts` (verification)

- `reviews/helpers.ts` is imported by `reviews/findings.ts`,
  `reviews/run-executor.ts` and re-exported through `reviews/service.ts`; none
  of them is a routes file. `reviews/routes.ts` imports only `ReviewService`
  (its `getContext` import is at line 5; it does not import `helpers`).
  Endpoints come from the caller file's own facts and blast is one hop, so
  P1.4 (>= 1 endpoint) fails for that file.
- `client/src/components/diff-viewer/helpers.ts` is in `client/`, whose files
  carry no `app.get(` endpoints either.

## How this was verified (read-only)

- `grep -rln "_shared/context" server/src server/test server/scripts`: exactly
  the 12 `routes.ts` files in the table, no other importer.
- `grep -nE "getContext|app\.(get|post|put|patch|delete)\("` over each
  `routes.ts` for the lines; the endpoint column was produced by running the
  `verbRe` regex copied from `extract.ts:185-186` over each file with Node
  (no repo files written); the call lines use the same rule as
  `extractReferences` (skip import and comment lines, `getContext(` not
  preceded by `.`/word char).
- `export` scan: every exported function/const in `server/src` was checked
  for references in `server/src`, `server/scripts`, `reviewer-core/src`;
  `trace-builder.ts` symbols had no references; `approxTokens`,
  `classifyFile`, `cloneStatusOf` were rejected because their own file or a
  test uses them.
- Constants: `MAX_CALLERS_PER_SYMBOL = 20` (`constants.ts:30`),
  `BFS_DEPTH = 2` (`constants.ts:49`).
- Not verified (needs the running app or index, which agents may not use):
  the actual rendered map, which 20 callers survive the cap, and the
  `index-state` value.
