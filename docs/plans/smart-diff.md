# Smart Diff — Development Plan

## Overview

The PR page's **Files changed** tab stops being one flat list. By default it
shows the changed files grouped by their **role** in a fixed order: core,
tests, wiring, docs, boilerplate. The reviewer reads the substance first and
skims the mechanical part. Each group header names the role, gives a one-line
description and counts its files. Docs and boilerplate start collapsed.

After **Run review**, the diff shows where the findings are. A group header
gets a red dot with the number of its files that have findings. A file card
gets a small red dot next to its path. The anchored code line gets a 3px left
bar in the severity colour and a severity label on the right, and the finding
itself appears as an inline `FindingCard` under that line. Accept and Dismiss
work from there. A finding whose line is not in the patch is listed at the end
of the file body and is never dropped.

A segmented **Smart order | Original order** toggle switches to the exact
GitHub file order, which keeps the dots and inline findings. The existing
comments button hides or shows GitHub comments and finding cards together.

The grouping comes from a new server route, `GET /pulls/:id/smart-diff`. It
makes no model call. A pure classifier, `classifyFile(path)`, decides the role
from the path alone. The classifier can be imported without HTTP, so L08 can
reuse it as a pre-prompt filter.

## Requirements

Criteria are numbered as in the task brief (P1 = items 1–7 and 9, P2 = item 7,
P3 = item 8). Each one is measurable through a named test or a command.

- R1 (P1, item 1): The Smart order shows exactly five groups in the order core →
  tests → wiring → docs → boilerplate. Each header shows the role label and
  "N files". An empty group is still listed, dimmed, with "0 files", and cannot
  be expanded.
- R2 (P1, item 2): Lock files are boilerplate. When the tab opens, docs and
  boilerplate are collapsed and core, tests and wiring are open. Inside a group,
  each `FileCard` keeps the `AUTO_EXPAND_MAX_LINES` (200) rule.
- R3 (P1, item 3): After a review, a group header shows a red dot and the number
  of **files** in the group that have findings, placed right before "N files".
  It is hidden when that number is 0. A file card header shows a 6px red dot
  with no number next to the path. The dot is separate from the
  `MessageSquare` GitHub comment counter.
- R4 (P1, item 4): Under the code line keyed `RIGHT:${finding.start_line}`
  (matched through `keysForLine`), the finding is rendered by the existing
  `FindingCard`: severity, title, rationale, suggested fix, and Accept and
  Dismiss wired to `useFindingAction` with `prId`. The line gets a 3px left bar
  in the severity colour and a right-side label with the severity icon:
  CRITICAL → "blocker", WARNING → "warning", SUGGESTION → "suggestion". Colours
  and icons come from `SEV` (`client/src/vendor/ui/primitives/tokens.ts`).
- R5 (P1, item 5): A segmented control, "Smart order" | "Original order", sits
  at the top right. Its container is a `--bg-surface` pill and the active
  button is `--bg-elevated`. Original order is a flat list in the order of
  `pr.files`, still with dots, bars and inline findings.
- R6 (P1, item 6): A finding whose `start_line` matches no rendered line of its
  file is listed in a block at the end of that file's body, styled like
  `OutdatedComments`.
- R7 (P2, item 7): One button hides and shows both the GitHub comment threads
  and the finding cards (inline and unanchored), plus the outdated-comments
  block. It is visible when the PR has GitHub comments or current findings. It
  defaults to "shown" when current findings exist, and to hidden otherwise (as
  today). Bars, line labels and dots stay visible while it is hidden
  (decision D7).
- R8 (P3, item 8):
  - (a) The group header is sticky, under the sticky PR header.
  - (b) A finding card collapses to one line: `FindingCard`'s header row
    toggles `expanded`. This was checked in `FindingCard.tsx:46,58`.
  - (c) Before any review, the line "Review hasn't been run yet — run agents to
    see findings here." is shown instead of the counters.
  - (d) Counters, dots and cards refresh after Run review, Accept or Dismiss,
    with no page reload.
  - (e) All new labels live in `client/messages/en/prReview.json` under
    `smartDiff`.
- R9 (P1, item 9): The header row shows "N files · +A −D" on the left and the
  toggle on the right. There is no large-PR banner and no tokens row.
  `split_suggestion.too_big` is always `false`.
- R10 (server): `GET /pulls/:id/smart-diff` returns a `SmartDiffResponse` that
  parses with `SmartDiff`. Another workspace's PR is a 404 `not_found`. The
  route reads `pr_files` (path, additions, deletions) and the findings of the
  latest review of each agent. `finding_lines` per file is the sorted, unique
  `start_line` of the **non-dismissed** findings for that path (decision D4).
  The route returns all five groups in role order. Files inside a group keep
  their read order. `split_suggestion` is
  `{ too_big: false, total_lines: Σ(additions + deletions), proposed_splits: [] }`.
- R11 (classifier): `classifyFile(path)` is pure, takes the first match in the
  rule order boilerplate → tests → wiring → docs → core, and uses the patterns
  of the brief, with no glob library. A table test covers every pattern and the
  three contested cases.
- R12: Every existing check of `server/` and `client/` stays green:
  typecheck, lint with no new error and no new warning, `lint:arch`, and the
  unit and integration lanes.

## Affected modules & contracts

- `server/src/vendor/shared/contracts/brief.ts` and its mirror
  `client/src/vendor/shared/contracts/brief.ts`: `SmartDiffRole` gains `tests`
  and `docs`.
- `server/src/modules/smart-diff/` (new module): constants, types, helpers
  (the classifier and the group builder), repository (a read model), service,
  routes.
- `server/src/modules/index.ts`: register `smartDiff` (hotspot, one owner).
- `server/test/`: `contracts.test.ts` (only if needed), new
  `smart-diff-classify.test.ts`, `smart-diff-helpers.test.ts` and
  `smart-diff.it.test.ts`.
- `client/src/lib/hooks/reviews.ts`: `reviewKeys.smartDiff`, `useSmartDiff`,
  and cache invalidation after runs and finding actions.
- `client/src/components/diff-viewer/`: findings API and helpers, markers on
  `CodeLine`, `UnanchoredFindings`, the `FileCard` dot, `SmartDiffGroup`, and
  `DiffViewer` grouping.
- `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/`: data
  hooks, order toggle, header row, the empty-state line, the hide/show button.
- `PrDetailView.tsx` passes `repoFullName` and `headSha` to `DiffTab`.
  `PrDetailHeader` publishes its height for the sticky group header (R8a).
- `client/messages/en/prReview.json` (hotspot, one owner).
- Docs: `server/README.md`, `server/INSIGHTS.md`, `client/INSIGHTS.md`.

Contracts:

- **Changed (callout)**: `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])`
  (was `['core','wiring','boilerplate']`). This is additive: every value that
  parsed before still parses. Nothing in `server/src` or `client/src` outside
  `vendor/shared` names `SmartDiffRole` today
  (`grep -rn SmartDiff server/src client/src server/test`), so no
  exhaustive `Record<SmartDiffRole, …>` breaks. `SmartDiffResponse =
  SmartDiff` already exists in `review-api.ts:71` and is not changed.
- `SmartDiffFile.pseudocode_summary` is `nullish`. The server omits it.

## Architecture changes

Rings follow `server/AGENTS.md` "Dependency direction".

- `server/src/modules/smart-diff/constants.ts`, **Domain**:
  - `ROLE_ORDER: readonly SmartDiffRole[] = ['core','tests','wiring','docs','boilerplate']`
    is the display order.
  - `RULE_ORDER = ['boilerplate','tests','wiring','docs'] as const` is the
    match order. `core` is the fallback.
  - `ROLE_PATTERNS: Record<(typeof RULE_ORDER)[number], readonly RegExp[]>` are
    anchored, linear RegExps over the normalised path. Every file that holds
    the role table is in this one file.
- `server/src/modules/smart-diff/types.ts`, **Domain**:
  - `SmartDiffSourceFile { path; additions; deletions }`.
  - `FindingLine { file: string; startLine: number }`.
  - `SmartDiffPullRef { id: string }`.
- `server/src/modules/smart-diff/helpers.ts`, **Domain, pure** (covered by
  `pure-module-files-stay-inside`):
  - `normalizePath(path)`: `\` becomes `/` and a leading `./` is stripped.
  - `classifyFile(path): SmartDiffRole`.
  - `findingLinesByPath(lines: FindingLine[]): Map<string, number[]>` returns
    sorted unique line numbers.
  - `buildSmartDiff(files, linesByPath): SmartDiff` returns all five groups in
    `ROLE_ORDER`, keeps the input order inside each group, and fills
    `split_suggestion`.
- `server/src/modules/smart-diff/repository.ts`, **Infrastructure**,
  read-only read model (server `AGENTS.md`: a grouped read for one screen may
  join other modules' tables in the repository that serves the screen):
  - `findPull(workspaceId, prId): Promise<SmartDiffPullRef | undefined>`.
  - `listFiles(prId): Promise<SmartDiffSourceFile[]>`, one `select` on
    `pr_files`.
  - `listFindingLines(prId): Promise<FindingLine[]>`, **one** query.
    `findings.review_id IN (SELECT DISTINCT ON (agent_id) id FROM reviews WHERE pr_id = $1 AND kind = 'review' ORDER BY agent_id, created_at DESC, id DESC)`
    `AND dismissed_at IS NULL`, with a distinct `(file, start_line)`. Postgres
    `DISTINCT ON` puts every NULL `agent_id` into one group, which matches
    `currentFindings`' `agent_id ?? ""` on the client. The PR list uses the
    same rule (`pulls/repository.ts:173-201`).

  There are three queries per request, a fixed number with no N+1. The
  repository writes nothing.
- `server/src/modules/smart-diff/service.ts`, **Application**:
  `SmartDiffService(container)` builds `new SmartDiffRepository(container.db)`,
  as `ConventionsService` does (`conventions/service.ts:61-62`). Its
  `get(workspaceId, prId)` throws `NotFoundError('Pull request not found')`
  when the pull is not found. Otherwise it loads the files and the finding
  lines (`Promise.all`) and returns `buildSmartDiff(...)`. No model call, no
  container getter.
- `server/src/modules/smart-diff/routes.ts`, **Edge**:
  `GET /pulls/:id/smart-diff`, `schema: { params: IdParams, response: { 200: SmartDiffResponse } }`,
  `getContext` first. Same shape as `intent/routes.ts:16-26`, but it builds
  `new SmartDiffService(app.container)` as conventions does, and it has no
  rate-limit override (a cheap read, under the global limit).
- `server/src/modules/index.ts`, **Edge**: `import smartDiff from './smart-diff/routes.js'`
  and a `smartDiff` entry.
- Client, all Client Components:
  - `client/src/lib/hooks/reviews.ts`: `reviewKeys.smartDiff(prId) = ["smart-diff", prId]`
    and `useSmartDiff(prId)`. The key is added to `runStateQueryKeys`, to the
    `useLiveRuns` effect, and to `onSuccess` of `useFindingAction`,
    `useDeleteRun` and `useDeleteReview`.
  - `client/src/components/diff-viewer/findings.ts` (new): the `DiffFindingApi`
    contract and its pure helpers. `components/` must not import from `app/`,
    so the viewer receives the card component as a slot (decision D2):
    ```ts
    export interface DiffFindingCardProps {
      f: FindingRecord; defaultExpanded?: boolean; pending?: boolean;
      repoFullName?: string | null; headSha?: string | null;
      onAction?: (action: FindingActionKind) => void;
    }
    export interface DiffFindingApi {
      byPath: ReadonlyMap<string, FindingRecord[]>;   // inline cards, current findings
      flaggedPaths: ReadonlySet<string>;              // files with finding_lines (server)
      show: boolean;                                  // the shared hide/show toggle
      pending: boolean;
      repoFullName?: string | null; headSha?: string | null;
      onAction: (findingId: string, action: FindingActionKind) => void;
      Card: ComponentType<DiffFindingCardProps>;      // FindingCard, passed by DiffTab
    }
    ```
    The helpers are `findingKey(f) = lineKey("RIGHT", f.start_line)`,
    `partitionFindings(findings, renderedKeys) → { byKey, unanchored }`,
    `topSeverity(findings)`, and `SEVERITY_LABEL_KEY` (CRITICAL → `blocker`,
    WARNING → `warning`, SUGGESTION → `suggestion`).
  - `CodeLine` gets the bar, the `FindingMarker` label and the inline cards.
    `FileCard` gets a `findings?: DiffFindingApi` prop, the dot and
    `UnanchoredFindings`.
  - `SmartDiffGroup` is a sticky header (chevron, 8px role square, bold label,
    muted description, red dot with the count, "N files") with its `FileCard`s.
    `DiffViewer` gets optional `groups` and `findings` props.
  - `DiffTab` reads `useSmartDiff`, `usePrReviews`, `usePrComments`,
    `useFindingAction` and `useQueryParams` itself. It builds the
    `DiffFindingApi` from `currentFindings(reviews)`
    (`app/repos/[repoId]/pulls/helpers.ts:107`, an ancestor route folder, so
    the import is allowed). The order lives in the URL, `?order=original`
    (decision D6).

```mermaid
sequenceDiagram
  participant Tab as DiffTab (client)
  participant Q as TanStack Query
  participant R as smart-diff/routes.ts
  participant S as SmartDiffService
  participant Repo as SmartDiffRepository
  participant H as helpers.ts (classifyFile, buildSmartDiff)

  Tab->>Q: useSmartDiff(prId), usePrReviews(prId)
  Q->>R: GET /pulls/:id/smart-diff
  R->>S: get(workspaceId, prId)
  S->>Repo: findPull (workspace-scoped) -> 404 if absent
  par
    S->>Repo: listFiles(prId)
  and
    S->>Repo: listFindingLines(prId) (latest review per agent, not dismissed)
  end
  S->>H: buildSmartDiff(files, findingLinesByPath(lines))
  H-->>Tab: 5 groups + finding_lines + split_suggestion
  Note over Tab: dots and counters from finding_lines, inline cards from currentFindings(reviews)
  Tab->>Q: Run review / Accept / Dismiss invalidate reviewKeys.smartDiff + reviews
```

The diagram shows that the server decides grouping and dot counts with no
model call, and the client renders the inline cards from the reviews it already
loads. Both sides apply the same "latest review per agent" rule.

### Task DAG

```mermaid
flowchart LR
  T1[T1 contract + mirror] --> T2[T2 classifier + group builder]
  T1 --> T6[T6 client hooks]
  T5[T5 i18n keys] --> T7[T7 diff-viewer findings + markers]
  T2 --> T3[T3 repo + service + route + registry]
  T7 --> T8[T8 SmartDiffGroup + DiffViewer groups]
  T6 --> T9[T9 DiffTab + PrDetailView + sticky offset]
  T8 --> T9
  T3 --> T10[T10 server tests, test-writer]
  T9 --> T11[T11 client tests, test-writer]
  T10 --> T12[T12 docs + insights]
  T11 --> T12
```

Waves: W1 = T1, T5 · W2 = T2, T6, T7 · W3 = T3, T8 · W4 = T9, T10 · W5 = T11 ·
W6 = T12. The tasks inside one wave own disjoint files.

## Brief repeated in every task (hard rules)

Every implementer and test-writer brief starts with these lines:

- No browser, no `curl` writes, no seed, migrate or SQL against
  `localhost:3000`, `localhost:3001` or the development database. Verify with
  package checks only.
- Never edit a lock file. Never install a package. No new dependency: no glob
  library. `picomatch` and `minimatch` are only transitive; do not import
  them.
- Do not stage or commit. No worktrees.
- Do not run `biome lint --write`. Fix only the lines you touched.
- Do not touch files outside your Owned paths. Another agent may be editing
  them at the same time.

## Phased tasks

### Phase 1 — Contract and messages (parallel: T1, T5)

#### T1 — Extend `SmartDiffRole` and mirror it
- Action: In `server/src/vendor/shared/contracts/brief.ts:108` set
  `SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate'])`
  (the display order). Copy the whole file to
  `client/src/vendor/shared/contracts/brief.ts`. In
  `server/test/contracts.test.ts:114-125`, add one assertion that
  `SmartDiffRole.options` equals that list. Change nothing else.
- Module: shared contracts (server + client mirror)
- Type: backend
- Skills to use: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/contracts.test.ts`
- Depends-on: none
- Known gotchas: the server copy is the source of truth, so mirror it right
  away (root `AGENTS.md`). `eval-ci.ts` and `productionize.ts` already differ
  from the mirror: that is baseline, leave them. The client imports shared
  contracts as `import type` only (`client/INSIGHTS.md` 2026-11-27).
- Risk: low
- Acceptance:
  - `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`
    prints nothing.
  - `cd server && pnpm typecheck` exits 0, and so does `cd client && pnpm typecheck`.
  - `cd server && pnpm exec vitest run test/contracts.test.ts` passes.

#### T5 — Smart Diff messages
- Action: In `client/messages/en/prReview.json`, inside `smartDiff`:
  - Change `coreLabel` to "Core logic".
  - Add `testsLabel` "Tests" and `docsLabel` "Docs". Keep `wiringLabel` and
    `boilerplateLabel`.
  - Add the descriptions: `coreDesc` "The substance of the change — review
    closely", `testsDesc` "Test files and fixtures", `wiringDesc` "Hooks the
    core into the app", `docsDesc` "Documentation and licensing",
    `boilerplateDesc` "Generated / mechanical — skim".
  - Add the toggle keys: `smartOrder` "Smart order", `originalOrder` "Original
    order", `orderLabel` "File order" (the aria-label of the toggle group).
  - Add `summary` "{count} files", used before the coloured `+A −D`.
  - Add `noReviewYet` "Review hasn't been run yet — run agents to see findings
    here."
  - Add the line labels `blocker` "blocker", `warning` "warning", `suggestion`
    "suggestion".
  - Add `unanchoredTitle` "Findings outside the diff" and `fileHasFindings`
    "Has findings" (title and aria-label of the file dot).
  - Add `groupFindingFiles` "{count} files with findings" (aria-label of the
    group dot), `loadError` "Could not load the Smart Diff" and `retry`
    "Retry".

  Keep the existing `largeTitle`, `largeBody`, `filesCount`, `findingLines`
  and `groupedByRole` keys (unused here; not deleted). The hide/show button
  keeps `detail.hideComments` and `detail.showComments`.
- Module: client / messages
- Type: ui
- Skills to use: frontend-architecture
- Owned paths: `client/messages/en/prReview.json`
- Depends-on: none
- Known gotchas: the file already has **uncommitted changes from another
  session** (intent follow-ups, see Baseline). Edit only the `smartDiff`
  block. Do not reformat the file. Message keys are camelCase.
- Risk: low
- Acceptance: `node -e "const m=require('/Users/marie/WebstormProjects/dev-digest/client/messages/en/prReview.json');for(const k of ['coreLabel','testsLabel','docsLabel','coreDesc','testsDesc','wiringDesc','docsDesc','boilerplateDesc','smartOrder','originalOrder','orderLabel','summary','noReviewYet','blocker','warning','suggestion','unanchoredTitle','fileHasFindings','groupFindingFiles','loadError','retry']) if(!m.smartDiff[k]) throw k;console.log(m.smartDiff.coreLabel)"`
  prints `Core logic`. `cd client && pnpm test` stays at 512 passed.

### Phase 2 — Independent building blocks (parallel: T2, T6, T7)

#### T2 — Classifier and group builder (pure)
- Action: Create `server/src/modules/smart-diff/{constants.ts,types.ts,helpers.ts}`
  as in Architecture changes. Patterns match the normalised path,
  case-sensitive, first match wins in the order boilerplate → tests → wiring →
  docs, and everything else is core:
  - boilerplate: basename ends `.lock`; basename is `pnpm-lock.yaml`,
    `package-lock.json` or `yarn.lock`; path starts `dist/` or `build/`; a
    `__snapshots__/` segment anywhere; ends `.snap`; basename contains
    `.generated.`; ends `.min.js`.
  - tests: ends `.test.ts`, `.test.tsx`, `.it.test.ts` or `.spec.ts`; a
    `test/`, `tests/` or `__tests__/` directory segment anywhere; path starts
    `e2e/`.
  - wiring: basename `index.ts` or `index.js`; basename contains `.config.`;
    basename `tsconfig*.json`; basename starts `.eslintrc`; basename starts
    `.env`; basename `docker-compose*.yml`; path starts `.github/` or
    `.claude/`.
  - docs: ends `.md`; path starts `docs/`; basename starts `README` or
    `CHANGELOG`; basename is `LICENSE`.

  The root-anchored patterns (`dist/**`, `build/**`, `e2e/**`, `docs/**`,
  `.github/**`, `.claude/**`) match only at the start of the path, as written
  in the course (decision D9). `buildSmartDiff` puts every file into
  `classifyFile(path)`'s group, keeps the input order, emits all five groups
  in `ROLE_ORDER`, sets `finding_lines` from the map (`[]` when absent), and
  sets `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`.
  It omits `pseudocode_summary`.
- Module: server / smart-diff
- Type: backend
- Skills to use: onion-architecture, typescript-expert, zod
- Owned paths: `server/src/modules/smart-diff/constants.ts`, `server/src/modules/smart-diff/types.ts`, `server/src/modules/smart-diff/helpers.ts`
- Depends-on: T1
- Known gotchas: these files may not import a repository, service, routes or
  the container (`.dependency-cruiser.cjs:82-94`). Import `SmartDiffRole` and
  `SmartDiff` as types from `@devdigest/shared`. Keep each RegExp linear: no
  nested quantifiers, and use `[^/]*` instead of `.*` inside a segment. Do not
  import `picomatch` or `minimatch`.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch`
  exits 0. Lint stays at 182 warnings, none in `src/modules/smart-diff/`.
  `grep -rn -e picomatch -e minimatch src/modules/smart-diff` prints nothing.

#### T6 — Client data hook and cache refresh
- Action: In `client/src/lib/hooks/reviews.ts`:
  - Add `smartDiff: (prId: PrId) => ["smart-diff", prId]` to `reviewKeys`.
  - Add `useSmartDiff(prId)`:
    `useQuery({ queryKey: reviewKeys.smartDiff(prId), queryFn: () => api.get<SmartDiffResponse>(\`/pulls/${prId}/smart-diff\`), enabled: !!prId })`.
  - Add `reviewKeys.smartDiff(prId)` to `runStateQueryKeys` (`:179-186`) and to
    the `useLiveRuns` effect (`:111-115`).
  - Invalidate `reviewKeys.smartDiff(prId)` in `onSuccess` of
    `useFindingAction` (`:221-223`), `useDeleteRun` (`:90-93`) and
    `useDeleteReview` (`:136`).
  - Update the existing exact-list assertion in
    `client/src/lib/hooks/reviews.test.ts:6` to include the new key. This is
    a behaviour change, not a weakened test.
- Module: client / lib/hooks
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/reviews.ts`, `client/src/lib/hooks/reviews.test.ts`
- Depends-on: T1
- Known gotchas:
  - Query keys come only from the key factory (`client/INSIGHTS.md`
    2026-11-27).
  - `import type { SmartDiffResponse }` only. A value import from
    `@devdigest/shared` breaks the Next bundle (2026-11-27), and
    `shared-imports.test.ts` catches it.
  - A `biome-ignore` for exhaustive deps goes above the hook call (2026-11-27).
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0
  with 512 passed or more, and `reviews.test.ts` checks that the smart-diff key
  is in `runStateQueryKeys("pr-1")`.

#### T7 — diff-viewer: findings API, line markers, unanchored block, file dot
- Action:
  - Create `client/src/components/diff-viewer/findings.ts` with
    `DiffFindingCardProps`, `DiffFindingApi`, `findingKey`,
    `partitionFindings`, `topSeverity` and `SEVERITY_LABEL_KEY` (see
    Architecture changes). `topSeverity` orders CRITICAL > WARNING >
    SUGGESTION.
  - `CodeLine`: add `findings: FindingRecord[]` (anchored to this line; may be
    empty) and `findingApi?: DiffFindingApi`. When the list is not empty:
    - The row gets `boxShadow: inset 3px 0 0 <SEV[top].c>` (or a
      `borderLeft` that keeps the gutter aligned).
    - A new `CodeLine/FindingMarker/` renders, at the right of the row, the
      `Icon[SEV[top].icon]` and `t("smartDiff.<label>")` in `SEV[top].c`.
    - When `findingApi.show` is true, under the row and after the comment
      threads, render `findingApi.Card` for each finding, most severe first,
      in the `cs.thread` rail. Pass `f`, `defaultExpanded`, `pending`,
      `repoFullName`, `headSha`, and
      `onAction={(a) => findingApi.onAction(f.id, a)}`.
  - Create `client/src/components/diff-viewer/UnanchoredFindings/` (like
    `OutdatedComments`: `cs.outdatedWrap` and `cs.outdatedTitle`, title
    `t("smartDiff.unanchoredTitle")`). It lists the same `Card`s.
  - `FileCard`: add `findings?: DiffFindingApi`. Take this file's findings from
    `findings.byPath.get(file.path)`, the rendered keys from `keysForLine`, and
    split them with `partitionFindings`. Render the dot (6px, `var(--crit)`,
    `title` and `aria-label` = `t("smartDiff.fileHasFindings")`) right after
    the path when `findings.flaggedPaths.has(file.path)`. It is placed before,
    and separate from, the `MessageSquare` counter. Pass each line its
    anchored findings, and render `UnanchoredFindings` at the end of the body
    when `findings.show` and there is at least one.

  New styles go into `CodeLine/styles.ts`, `FileCard/styles.ts` and
  `UnanchoredFindings/styles.ts`. Edit the shared `diff-viewer/styles.ts` only
  for `lineRowFor` if the bar must live there. Bars, labels and dots ignore
  `show` (decision D7).
- Module: client / components/diff-viewer
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/components/diff-viewer/findings.ts` (new), `client/src/components/diff-viewer/CodeLine/**`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/FileCard/styles.ts` (new), `client/src/components/diff-viewer/FileCard/helpers.ts`, `client/src/components/diff-viewer/UnanchoredFindings/**` (new), `client/src/components/diff-viewer/styles.ts`
- Depends-on: T5
- Known gotchas:
  - `components/` must not import from `src/app` (client `AGENTS.md`
    Architecture), so the card arrives as `findingApi.Card`.
  - Import `SEV` and `Icon` from `@devdigest/ui` (the barrel), never from a
    file inside `vendor/ui`.
  - Keep each function under 150 lines and cognitive complexity 15. Biome
    under-counts JSX, so measure the real span (`client/INSIGHTS.md`
    2026-11-28). Use named React imports.
  - `FileCard`'s `useState` for `open` stays as it is (R2).
  - Do not put white text on a severity fill (2026-11-21).
  - `FindingCard`'s header is a clickable `div`, which is a lint baseline in
    `biome.json`. Do not copy that pattern.
- Risk: medium (`CodeLine` renders every diff line; keep the added work to a
  `Map` lookup)
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0
  with 512 passed or more. Lint stays at 129 warnings or fewer, none in
  `src/components/diff-viewer/`.
  `grep -rn -e "from \"@/app" -e "src/app" src/components/diff-viewer` prints
  nothing.

### Phase 3 — Server use case and client grouping (parallel: T3, T8)

#### T3 — Repository, service, route, registration
- Action: Create `server/src/modules/smart-diff/{repository.ts,service.ts,routes.ts}`
  as in Architecture changes. Write `listFindingLines` with Drizzle:
  - a subquery built with `selectDistinctOn([t.reviews.agentId], { id: t.reviews.id })`,
    `.where(and(eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')))` and
    `.orderBy(t.reviews.agentId, desc(t.reviews.createdAt), desc(t.reviews.id))`;
  - then `selectDistinct({ file, startLine }).from(t.findings).where(and(inArray(t.findings.reviewId, sub), isNull(t.findings.dismissedAt)))`.

  `findPull` selects `id` from `pull_requests` scoped by `workspace_id`.
  Register the route in `server/src/modules/index.ts` as `smartDiff`, after
  `intent`, and update the doc comment there that lists future modules
  (smart-diff is no longer future).
- Module: server / smart-diff + modules registry (hotspot)
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security, typescript-expert
- Owned paths: `server/src/modules/smart-diff/repository.ts`, `server/src/modules/smart-diff/service.ts`, `server/src/modules/smart-diff/routes.ts`, `server/src/modules/index.ts`
- Depends-on: T2
- Known gotchas:
  - The repository returns the domain types from `types.ts`, never
    `$inferSelect`. Check it with
    `grep -rnE '\$inferSelect' src/modules | grep -vE '/repository(\.ts|/)'`,
    which must print nothing.
  - No sibling-module import: the repository reads the `reviews` and
    `findings` tables through `db/schema`, not through `ReviewRepository`.
    This is allowed for a read model; never write here.
  - Errors extend `AppError` (`NotFoundError`), as an accepted deviation.
  - Every query scopes by workspace through the pull lookup first.
  - Do not copy the intent service: no model call, no in-flight map.
  - `routes-smoke.test.ts` builds the whole app, so the new plugin must
    register without a database call at build time.
  - Do not edit server files while a review runs in the dev app
    (`server/INSIGHTS.md` 2026-11-27).
- Risk: medium (a new route and query; the integration lane is required)
- Acceptance:
  - `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch` exits 0, with
    "no dependency violations found" and lint at 182 warnings.
  - `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes 374/374 or more.
  - The `$inferSelect` grep above prints nothing.
  - The integration proof is T10.

#### T8 — `SmartDiffGroup` and grouped `DiffViewer`
- Action:
  - Create `client/src/components/diff-viewer/SmartDiffGroup/{SmartDiffGroup.tsx,index.ts,styles.ts,constants.ts}`.
    `constants.ts` holds `ROLE_META: Record<SmartDiffRole, { color; labelKey; descKey; defaultOpen }>`:
    - core: `var(--accent)`, open;
    - tests: `#8b5cf6`, open (decision D10);
    - wiring: `var(--warn)`, open;
    - docs: `var(--ok)`, collapsed;
    - boilerplate: `var(--text-muted)`, collapsed.
  - Props: `role`, `files: PrFile[]`, `flaggedCount: number`, `commenting?`,
    `findings?`.
  - The header is a `<button aria-expanded>` with the chevron, an 8px square
    in the role colour, the bold label, the muted description, then (only when
    `flaggedCount > 0`) a red dot and the number with
    `aria-label = t("smartDiff.groupFindingFiles", { count })`, then
    `t("smartDiff.filesCount", { count: files.length })`.
  - The header is `position: sticky`,
    `top: var(--pr-header-h, 0px)`, `zIndex: 4` (below the PR header's 5),
    background `var(--bg-primary)`.
  - An empty group (`files.length === 0`) has `opacity: 0.5` and a disabled
    button, and is never expanded. When open, the group renders one `FileCard`
    per file.
  - `DiffViewer`: add `groups?: { role: SmartDiffRole; files: PrFile[]; flaggedCount: number }[]`
    and `findings?: DiffFindingApi`. With `groups`, it renders a
    `SmartDiffGroup` per group; without, the current flat list. Both paths
    pass `findings` to every `FileCard`.
  - `diff-viewer/index.ts`: also export the types `DiffFindingApi`,
    `DiffFindingCardProps` and `DiffGroup`.
- Module: client / components/diff-viewer
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/components/diff-viewer/SmartDiffGroup/**` (new), `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/index.ts`
- Depends-on: T7
- Known gotchas:
  - `useTranslations("prReview")` for the `smartDiff.*` keys; the viewer's own
    texts stay in `shell`.
  - `SmartDiffRole` is `import type`.
  - The PR header is sticky at `top: 0` with `zIndex: 5`
    (`PrDetailHeader/styles.ts:5-8`). A group header at `top: 0` would slide
    under it, hence the variable, which T9 sets.
  - The `{count && …}` pattern renders "0", so use `count > 0 &&`.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0
  with 512 passed or more and no new lint warning.

### Phase 4 — Screen and server tests (parallel: T9, T10)

#### T9 — `DiffTab`: order toggle, header row, findings wiring
- Action:
  - `DiffTab` props: `prId`, `files`, `canComment`, `repoFullName`, `headSha`
    (`filesCount` is dropped: the summary counts `files`). It calls
    `useSmartDiff(prId)`, `usePrReviews(prId)`, `usePrComments(prId)`,
    `useCreatePrComment(prId)`, `useFindingAction()` and `useQueryParams()`.
  - `DiffTab/helpers.ts` (pure):
    - `toViewerGroups(smartDiff, files)` maps each server group's paths to the
      `PrFile`s of `files`. Inside a group it sorts by index in `files` (the
      GitHub order). A path missing from `files` is skipped. A `files` entry
      missing from the response is appended to `core`, so nothing is dropped.
      It returns `flaggedCount` = the number of files with
      `finding_lines.length > 0`.
    - `flaggedPaths(smartDiff)`.
    - `findingsByPath(findings)`: the current findings grouped by `file`.
    - `diffTotals(files)` returns `{ count, additions, deletions }`.
    - `hasReview(reviews)` is true when some review has `kind === "review"`.
  - State: `const [showChoice, setShowChoice] = useState<boolean | null>(null)`.
    `show = showChoice ?? currentCount > 0`, a derived value, not stored. A
    posted comment sets `setShowChoice(true)`, as today.
  - The hide/show button is visible when `commentCount + currentCount > 0`.
    Its label is `detail.hideComments` or `detail.showComments` with
    `count = commentCount + currentCount`.
  - Order: `query.get("order") === "original"` means the flat list; any other
    value means smart. `DiffTab/constants.ts` holds `ORDER_PARAM = "order"`.
  - `DiffTab/OrderToggle/` is a `role="group"` with
    `aria-label=t("smartDiff.orderLabel")` and two `<button aria-pressed>`.
    The container is `var(--bg-surface)`, a pill with a 1px `var(--border)`;
    the active button is `var(--bg-elevated)`.
  - `DiffTab/DiffTabHeader/` replaces the `SectionLabel`. On the left:
    `t("smartDiff.summary", { count })` · `+A` (`--code-add-text`) `−D`
    (`--code-del-text`). On the right: the hide/show button, then
    `OrderToggle`. When `!hasReview(reviews)` it renders the
    `t("smartDiff.noReviewYet")` line under the row.
  - Smart order with `useSmartDiff` loading shows a `Skeleton`. An error shows
    `ErrorState` with `t("smartDiff.loadError")` and a retry that refetches.
    Original order does not wait for it: the dots appear when it arrives.
  - `DiffFindingApi` is built with `Card: FindingCard` (imported from
    `../FindingCard`), `byPath`, `flaggedPaths`, `show`,
    `pending: action.isPending`, `repoFullName`, `headSha` and
    `onAction: (findingId, act) => action.mutate({ findingId, action: act, prId })`.
    Inline cards open expanded (`defaultExpanded`), so Accept and Dismiss are
    visible, and collapse to one line on header click (R8b).
  - `PrDetailView.tsx:95-100` passes `repoFullName` and `headSha={pr.head_sha}`
    and drops `filesCount`.
  - Sticky offset (R8a): `PrDetailHeader/hooks/useHeaderHeightVar.ts` (new) is
    a `ResizeObserver` on the header root that writes
    `--pr-header-h: <height>px` on the header's parent element and removes it
    on unmount. `PrDetailHeader.tsx` attaches its `ref`.
- Module: client / PR detail route
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, next-best-practices, typescript-expert
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/**` (except `DiffTab.test.tsx` and `helpers.test.ts`, which belong to T11), `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/hooks/useHeaderHeightVar.ts` (new)
- Depends-on: T6, T8
- Known gotchas:
  - A tab reads its own data with hooks (`client/INSIGHTS.md` 2026-11-27).
  - Derive, do not store: no `useEffect` that copies "findings exist" into
    state.
  - Order belongs in the URL (client `AGENTS.md`: a sort lives in the query).
  - `FindingCard` is route-private and stays where it is. `DiffTab` is in the
    same `_components` folder, so the import is legal (decision D2).
  - `useQueryParams` uses `next/navigation`, so tests mock it.
  - `@testing-library/user-event` is not installed (2026-11-28).
  - Keep each function under 150 lines and cognitive complexity 15, so split
    the header and the content.
  - The `ResizeObserver` effect must clean up: an external system, so an effect
    is right here.
- Risk: medium (most of the visible behaviour)
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0
  with 512 passed or more and no new lint warning. In the running app, the
  user checks the tab (the agent does not open `:3000`):
  - five groups, docs and boilerplate closed;
  - the toggle switches order;
  - after a review, the dots, bars and inline cards show, and Accept updates
    the card and counters without a reload;
  - a group header sticks under the PR header.

#### T10 — Server tests (test-writer)
- Action: Write:
  - `server/test/smart-diff-classify.test.ts`: a table test (`it.each`) over
    `classifyFile`. At least one row per pattern of R11, plus:
    - normalisation: `./src/a.ts` is core, `src\\x.test.ts` is tests;
    - root anchoring: `server/dist/x.js` is core, `dist/x.js` is boilerplate
      (D9);
    - `src/index.tsx` is core, `server/src/modules/intent/index.ts` is wiring;
    - `server/pnpm-lock.yaml` is boilerplate; `client/vitest.config.ts`,
      `.env.example` and `docker-compose.dev.yml` are wiring;
    - `LICENSE`, `README`, `docs/plans/x.md` are docs; `src/foo.ts` is core.

    The three contested cases each go in a named `it` whose title records the
    decision:
    - `__tests__/__snapshots__/x.snap` → boilerplate ("boilerplate rules run
      before tests");
    - `.claude/skills/security/SKILL.md` → wiring ("wiring runs before docs");
    - `e2e/README.md` → tests ("tests run before docs, course order kept").
  - `server/test/smart-diff-helpers.test.ts`:
    - `buildSmartDiff` returns five groups in `ROLE_ORDER` even for `[]`;
    - the input order is kept inside a group;
    - `total_lines` is the sum, `too_big` is false, `proposed_splits` is `[]`;
    - `findingLinesByPath` sorts and de-duplicates;
    - the output parses with `SmartDiff.parse`.
  - `server/test/smart-diff.it.test.ts`, based on
    `pulls-comments.it.test.ts:20-70`. Fixture names are prefixed `smartdiff-`
    so they cannot collide with the seed. Cases:
    1. Before any review, the response parses with `SmartDiff`, has five
       groups in order, has the lock file in boilerplate and the `.md` in docs,
       and has every `finding_lines` empty.
    2. Insert two reviews by agent A (old and new) and one by agent B, with
       findings, including a dismissed one, a duplicate line and an unknown
       file. `finding_lines` holds only the latest review per agent,
       non-dismissed, sorted and unique. The superseded review's lines are
       absent, and the unknown file adds no file.
    3. A PR of another workspace (insert a workspace as in
       `intent.it.test.ts:127-136`) gives 404.
    4. An unknown uuid gives 404.
- Module: server tests
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, typescript-expert
- Owned paths: `server/test/smart-diff-classify.test.ts`, `server/test/smart-diff-helpers.test.ts`, `server/test/smart-diff.it.test.ts` (all new)
- Depends-on: T3
- Known gotchas:
  - A database test is `*.it.test.ts` and starts its own Postgres
    (Testcontainers). It never touches the development database.
  - `seed()` runs in `beforeAll`, so use non-colliding names
    (`server/INSIGHTS.md` Recurring 2026-11-27).
  - Insert reviews with explicit `createdAt` values in the past, so "latest"
    is deterministic (2026-11-28 entry on `now()`).
  - Test files only: report a bug in product code, do not fix it.
- Risk: low
- Acceptance:
  - `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` passes,
    with the two new unit files included.
  - `pnpm exec vitest run smart-diff.it.test` passes, which needs Docker. If
    Docker is not available the file is skipped by `dockerAvailable()`: report
    that as "not run", not as passed.
  - `pnpm typecheck && pnpm lint` exits 0.

### Phase 5 — Client tests (sequential)

#### T11 — Client tests (test-writer)
- Action: Write:
  - `client/src/test/fixtures/smart-diff.ts`: `makeSmartDiff(overrides)` and
    `makeFinding(overrides)` (or `makeReview` with findings, if missing),
    each through `Schema.strict().parse`, like `fixtures/runs.ts`.
  - `client/src/components/diff-viewer/findings.test.ts`:
    - `partitionFindings` puts a finding on a rendered `RIGHT:n` key in
      `byKey`; one on a missing line or a deleted-only line goes to
      `unanchored`;
    - `topSeverity` returns CRITICAL over WARNING;
    - `SEVERITY_LABEL_KEY` maps all three.
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/helpers.test.ts`:
    - `toViewerGroups` keeps the GitHub order inside a group;
    - a file the server did not return goes to core;
    - `flaggedCount` counts files, not lines.
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx`:
    `vi.mock("@/lib/hooks/reviews")` with `vi.hoisted` spies for `mutate`, and
    `vi.mock("@/lib/query-params")`. It uses `fireEvent` and `renderWithIntl`
    (as in `FindingCard.test.tsx`). Flows:
    1. The headers show in order Core logic, Tests, Wiring, Docs, Boilerplate
       with counts. An empty group shows "0 files". The Docs and Boilerplate
       buttons have `aria-expanded="false"`, the others `"true"`. "Review
       hasn't been run yet" is shown when there are no reviews.
    2. With findings: the group header shows the file count of flagged files
       (two findings in one file give "1"); the file has a "Has findings" dot;
       the inline card's title sits directly after the code line with that
       number; the line shows "blocker" for a CRITICAL; a finding on a
       non-patch line is listed under "Findings outside the diff".
    3. Clicking Accept calls `mutate` with
       `{ findingId, action: "accept", prId }`.
    4. Clicking "Hide comments (N)" removes the inline cards and keeps the
       "blocker" label.
    5. Clicking "Original order" calls the query setter with
       `("order", "original")`. Rendered with `order=original`, the files
       appear flat in `pr.files` order, still with the dot.
- Module: client tests
- Type: ui
- Skills to use: react-testing-library, typescript-expert
- Owned paths: `client/src/test/fixtures/smart-diff.ts` (new), `client/src/components/diff-viewer/findings.test.ts` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/helpers.test.ts` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx` (new)
- Depends-on: T9
- Known gotchas:
  - A `mutate` spy must come from `vi.hoisted` (`client/INSIGHTS.md`
    2026-11-21).
  - Fixtures are the only non-test place allowed value imports from
    `@devdigest/shared` (2026-11-28).
  - No `user-event`; use `fireEvent`.
  - Test behaviour, not CSS: for the bar, assert the label text and not
    `boxShadow`.
  - Test files only: report a product bug, do not fix it.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` exits 0.
  The test count is above 512, and the four new files pass.

### Phase 6 — Docs (sequential, last)

#### T12 — README and insights
- Action:
  - `server/README.md`: add a `smartDiff["smart-diff<br/>/pulls/:id/smart-diff"]`
    node to the module diagram (`README.md:69-74`). Add a short paragraph near
    the intent one (`:103-109`) that covers:
    - `GET /pulls/:id/smart-diff` answers a `SmartDiffResponse`;
    - there is no model call;
    - the five roles in order and the rule order;
    - `finding_lines` = the latest review per agent, non-dismissed;
    - `split_suggestion.too_big` is always false for now.

    Update the `<!-- updated from: … -->` line.
  - Append dated entries (engineering-insights, append-only, anchored `Edit`):
    - `server/INSIGHTS.md` under Codebase Patterns: the smart-diff read model
      reads `reviews` and `findings` itself, with the `DISTINCT ON` "latest
      per agent" rule matching `currentFindings`, and the classifier sits in
      the smart-diff module.
    - `client/INSIGHTS.md` under Codebase Patterns: diff-viewer gets the card
      through a slot so `components/` never imports `app/`, and
      `--pr-header-h` for sticky children.
    - Anything else the implementers report.
- Module: docs
- Type: backend
- Skills to use: engineering-insights, mermaid-diagram
- Owned paths: `server/README.md`, `server/INSIGHTS.md`, `client/INSIGHTS.md`
- Depends-on: T10, T11
- Known gotchas: never rewrite an insights entry and never `Write` the whole
  file. `docs/demos/feat-l03-homework.md` is written by the main session, not
  here.
- Risk: low
- Acceptance: `grep -n "smart-diff" server/README.md` prints the diagram node
  and the paragraph. `grep -c "2026-" server/INSIGHTS.md client/INSIGHTS.md`
  is higher than before the task.

## Traceability (criterion → task)

| Criterion | What | Tasks (test) |
|---|---|---|
| P1-1 | 5 groups, fixed order, label + count, empty dimmed "0 files" | T1, T2, T3, T5, T8, T9 (T10 helpers + it case 1, T11 flow 1) |
| P1-2 | lock = boilerplate; docs/boilerplate collapsed; AUTO_EXPAND kept | T2, T8, T7 (T10 classify, T11 flow 1) |
| P1-3 | group dot = files with findings, hidden at 0, before "N files"; file 6px dot, separate from MessageSquare | T3, T7, T8, T9 (T10 it case 2, T11 flow 2) |
| P1-4 | inline FindingCard under `RIGHT:start_line`; Accept/Dismiss via useFindingAction; 3px bar + label/icon from SEV | T7, T9 (T11 flows 2–3, findings.test) |
| P1-5 | Smart / Original toggle, design pill; Original = flat `pr.files` order with markers | T9 (T11 flow 5) |
| P1-6 | findings off the patch in a block at the end of the file body | T7 (findings.test, T11 flow 2) |
| P1-9 | header "N files · +A −D" left, toggle right; no banner, no tokens row | T9, T2 (too_big false) |
| P2-7 | one toggle for comments + findings; visible when either exists; default shown with findings | T9, T7 (T11 flow 4) |
| P3-8a | sticky group header | T8, T9 (user check in the running app) |
| P3-8b | finding comment collapsible to one line | T9 (existing `FindingCard` behaviour, `FindingCard.tsx:58`) |
| P3-8c | "Review hasn't been run yet…" before any review | T5, T9 (T11 flow 1) |
| P3-8d | counters refresh after Run review / Accept without reload | T6 (reviews.test), T9 (user check) |
| P3-8e | labels in `prReview.json` `smartDiff` | T5 |
| Server | route, 404 cross-workspace, latest per agent, all groups | T3 (T10 it cases 1–4) |
| Classifier | pure, rule order, contested cases, no glob lib | T2 (T10 classify) |
| R12 | all checks green | every task's Acceptance |

## Decisions and deviations

Where the course text, the course video and the design disagree, the course
criteria (P1/P2/P3) win.

- **D1. Initial collapse.** The video starts with every group collapsed. Here
  core, tests and wiring are open and docs and boilerplate collapsed, as P1-2
  requires.
- **D2. How the finding card reaches the shared diff viewer.**
  `components/diff-viewer` must not import from `src/app` (client `AGENTS.md`:
  "Imports point one way: app/ → components/ → lib/"). The viewer declares a
  structural `DiffFindingCardProps` and takes `Card: ComponentType<…>` in
  `DiffFindingApi`. `DiffTab` (the app layer) passes the existing `FindingCard`.
  `FindingCard` is not moved: its only other consumer is `FindingsPanel` in
  the same route, so a move would add churn (component, test, constants,
  helpers, imports) for no second route. This is not a render factory: `Card`
  is a module-level component with a stable identity.
- **D3. Severity text labels.** The video shows no "blocker / warning /
  suggestion" text on the line. P1-4 asks for them, so they are added, from
  `SEV` colours and icons, with no new palette.
- **D4. Which findings count.** Dots, group counters and line markers count
  the **non-dismissed** findings of the latest review of each agent. Inline
  and unanchored cards show **all** current findings, dismissed ones muted by
  `FindingCard`, so a Dismiss can be undone in place. The server
  (`dismissed_at IS NULL` + `DISTINCT ON`) and the client (`currentFindings`
  for cards, server `finding_lines` for dots) apply this one rule. This
  differs from the PR list, which also counts dismissed findings
  (`pulls/repository.ts:208-229`). Consequence: Dismiss removes the dot after
  the refetch.
- **D5. Extra buttons from the video** ("Turn into eval case", "Learn",
  "Thread") are left out. They are not in the criteria and have no backend.
- **D6. One toggle, not "Hide findings (N)".** The video has a separate
  "Hide findings (N)" button. P2 says "same toggle as GitHub comments", so the
  existing `DiffTab` button controls both, with N = comments + current
  findings. The Smart/Original order is kept in the URL (`?order=original`),
  because client `AGENTS.md` keeps a sort in the query. Default is smart.
- **D7. Markers while hidden.** Bars, line labels and file and group dots stay
  visible when comments are hidden. They are props of `CodeLine` and
  `FileCard`, independent of `show`, so this costs nothing. Only cards,
  threads and the outdated/unanchored blocks are hidden.
- **D8. No large-PR banner and no tokens row.** The video and the old
  `smartDiff.largeTitle` key have them. P1-9 removes them, and `too_big` is
  always false. The old keys stay unused (not deleted).
- **D9. Root-anchored patterns.** `dist/**`, `build/**`, `e2e/**`, `docs/**`,
  `.github/**` and `.claude/**` match only at the start of the path, as
  written. In this repo `server/dist/...` would be core. Changing that is a
  one-line constant edit if wanted.
- **D10. Role colours.** core `var(--accent)`, wiring `var(--warn)`, docs
  `var(--ok)` (the app's green), boilerplate `var(--text-muted)`. The UI kit
  has **no purple CSS variable** (`client/src/vendor/ui/styles.css:11-85`).
  Tests use `#8b5cf6`, the purple already used in the app's palette
  (`vendor/ui/primitives/Avatar.tsx:10`, `agents/_components/AgentCard/constants.ts:7`),
  as a constant in `SmartDiffGroup/constants.ts`. No new variable is added to
  the UI kit.
- **D11. Five roles instead of the design's three.** The design (and the old
  contract) has core / wiring / boilerplate. The course text has five, so the
  contract gains `tests` and `docs` (T1). `coreLabel` becomes "Core logic", as
  in the video and the design.
- **D12. Header row replaces `SectionLabel`.** The design's `SmartDiff()`
  header ("N files · +A −D" left, toggle right) replaces the "Files changed ·
  N files" label. The hide/show button moves into the same row, left of the
  toggle.
- **D13. File order inside a group.** `pr_files` has no position column, and
  both reads select it without `ORDER BY`. The client therefore sorts each
  group by the index in `pr.files` (the order the page shows), so Smart order
  and Original order agree even if Postgres returns rows in another order.
- **D14. Classifier location.** `classifyFile` lives in
  `server/src/modules/smart-diff/helpers.ts`: pure and importable without
  HTTP. `lint:arch` forbids a sibling-module import, so when L08 needs it from
  `reviews`, it moves to `server/src/modules/_shared/` or `reviewer-core`.
  It is not moved up now for a consumer that does not exist yet.
- **D15. Inline cards open expanded.** Accept and Dismiss are then visible
  under the line. One click on the header collapses a card to one line (P3).
- **D16. Section title kept above the header row** (added after the plan
  verification, overrides part of D12). The course mockup shows
  "‹› REVIEWER-ORDERED DIFF" above "N files · +A −D", so a `SectionLabel` with
  `smartDiff.title` stays above the row; the hide/show button and the toggle
  stay in the row as D12 says.
- **D17. Test-writer could not write in the sibling worktree.** Its path
  guard resolves the project root from `CLAUDE_PROJECT_DIR`, so the server
  tests (T10) were written by the main session from the test-writer's own
  test list; the client tests (T11) ran after the branch moved back to the
  main checkout and were written by the test-writer.

## Baseline

Run on 2026-11-29 during planning.

**Branch note:** the baseline was measured while another session had the
checkout on `fix/intent-layer-followups`. Waves 1–4 were then built in a
sibling worktree on `feat/l03-homework` and moved back to the main checkout;
the final numbers are in the pull request.

| Package | Command | Result |
|---|---|---|
| server | `pnpm typecheck` | exit 0 |
| server | `pnpm lint` | exit 0, "Found 182 warnings. Found 2 infos." |
| server | `pnpm lint:arch` | "no dependency violations found (196 modules, 517 dependencies cruised)" |
| server | `pnpm exec vitest run --exclude '**/*.it.test.ts'` | "Test Files 35 passed (35) / Tests 374 passed (374)" |
| client | `pnpm typecheck` | exit 0 |
| client | `pnpm lint` | exit 0, "Found 129 warnings. Found 12 infos." |
| client | `pnpm test` | "Test Files 73 passed (73) / Tests 512 passed (512)" |

The integration lane (`pnpm exec vitest run .it.test`, needs Docker) was not
run during planning.

Baseline, do not fix:

- `eval-ci.ts` and `productionize.ts` differ from their client mirrors
  (`diff -rq`).
- Existing lint warnings, including `FindingCard.tsx`'s clickable `div`.
- The uncommitted intent follow-up changes are another session's work.

## Testing strategy

From root `AGENTS.md` "Verify a change", inside each package:

- server: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` after T1, T2 and T3.
  `pnpm exec vitest run .it.test` (Docker, own disposable Postgres) after T10,
  because T3 adds a route and a query.
- client: `pnpm typecheck` · `pnpm lint` · `pnpm test` after T1 (typecheck),
  T5, T6, T7, T8, T9 and T11.
- Final run: every lane in both packages, with quoted output. Counts must be
  at or above the baseline: server unit tests above 374, client tests above
  512, lint warnings at or below 182 and 129.
- Not done by any agent: the live app, the development database, seed or
  migrate. The user checks the tab in the running app after a reload.

## Risks & mitigations

- **Shared checkout.** Another session worked in the same folder. Mitigation:
  the waves ran in a sibling worktree on `feat/l03-homework`, then the branch
  moved back to the main checkout once that session left it.
- **Two sources for one screen** (server `finding_lines` for dots, client
  `reviews` for cards). For a moment after a refetch they can disagree.
  Mitigation: one rule on both sides (D4), and both keys invalidated together
  (T6). The T10 integration case 2 pins the server rule.
- **`CodeLine` cost on large diffs.** Mitigation: partition the findings once
  per `FileCard` (`useMemo`) and give each line a prebuilt array, an O(1)
  `Map` lookup.
- **Sticky header overlap.** The PR header is sticky with a variable height.
  Mitigation: `--pr-header-h` from a `ResizeObserver` (T9). Residual risk:
  only the user can check the layout in the browser.
- **Contract edit ripples.** `SmartDiffRole` is widened, which is additive. No
  consumer exists outside `vendor/shared`. Mitigation: T1 typechecks both
  packages.
- **Classifier edge cases.** Root anchoring (D9) and case sensitivity
  (`readme.md` is still docs through `.md`, but `Readme` with no extension is
  core). Mitigation: the table test records them.
- Out-of-scope discovery: the PR list counts dismissed findings while the
  Smart Diff does not (D4). That is reported, not changed.

## Out of scope

- The large-PR banner, `proposed_splits` and the tokens row (always empty or
  false here).
- `pseudocode_summary`.
- Turn into eval case, Learn and Thread buttons.
- Moving the classifier to `_shared` or `reviewer-core` for L08.
- Fixing the `eval-ci.ts` and `productionize.ts` mirror drift.
- `docs/demos/feat-l03-homework.md` (written by the main session).
- e2e flows.

## Red-flags check

- [x] Every requirement maps to a task (traceability table above).
- [x] Dependencies form a DAG: T1 and T5 have no dependency. T2 and T6
  depend on T1. T7 depends on T5. T3 depends on T2. T8 depends on T7. T9
  depends on T6 and T8. T10 depends on T3. T11 depends on T9. T12 depends on
  T10 and T11. There are no cycles.
- [x] Concurrent tasks have non-overlapping owned paths:
  - W1: T1 shared files, T5 messages.
  - W2: T2 `smart-diff/{constants,types,helpers}`, T6 `lib/hooks/reviews*`,
    T7 the `diff-viewer` line, file and findings files.
  - W3: T3 `smart-diff/{repository,service,routes}` and `modules/index.ts`,
    T8 `SmartDiffGroup`, `DiffViewer` and `index.ts`.
  - W4: T9 `DiffTab/**` minus its tests, `PrDetailView`, `PrDetailHeader`;
    T10 `server/test/smart-diff*`.
- [x] Each hotspot file has one owner task:
  - `modules/index.ts` belongs to T3;
  - the shared contract and its mirror belong to T1;
  - `prReview.json` belongs to T5;
  - `container.ts` and `mocks.ts` are untouched (no new port or getter).
- [x] Every Acceptance is measurable (a command and its expected result; the
  UI layout is checked by the user in the running app).
- [x] The edit to an existing shared contract (`SmartDiffRole`) is called out
  explicitly.
