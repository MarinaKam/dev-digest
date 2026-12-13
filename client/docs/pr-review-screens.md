# PR review screens
<!-- updated from: client/src/lib/hooks/{intent,brief}.ts, client/src/app/repos/[repoId]/pulls/[number]/_components/{IntentCard,OverviewTab,BriefBanner,RiskAreas,ReviewFocus,BriefMissingInputs,DiffTab}/, client/src/components/diff-viewer/{SmartDiffGroup,FileCard}/, client/messages/en/brief.json -->

How the two review screens are put together, where their data comes from, and
the UI patterns a change here is expected to follow. Paths are relative to
`src/app/repos/[repoId]/pulls/`.

## PR list — `page.tsx`

```
page.tsx                       thin entry, renders PullsView
└─ PullsView                   _components/PullsView    (?status, ?sort)
   ├─ FilterBar                _components/FilterBar
   └─ PullsList                _components/PullsList    loading / error / empty / rows
      └─ PRRow                 _components/PRRow
         ├─ CircularScore      score of the latest review
         ├─ FindingsPopover    _components/FindingsPopover   (FINDINGS column)
         │  └─ SeverityTally   _components/SeverityTally
         └─ RunCostBadge       _components/RunCostBadge
```

`constants.ts`, `helpers.ts` and `styles.ts` beside `page.tsx` hold what both
screens share: severity levels and their order, `countBySeverity`,
`visibleFindings`, `filterPulls`, cost and token formatting.

- Data: `usePulls(repoId)` → `GET /repos/:id/pulls`, one request for the whole
  list. It polls every 60 seconds, and every 4 seconds while any listed PR has
  `active_runs > 0` (`pullsRefetchInterval` in `src/lib/hooks/pulls.ts`).
- The list response carries counts, not findings. A row requests its findings
  (`usePrReviews`) the first time its findings list is opened.
- While a review runs, STATUS reads "Reviewing…" and the score and findings of
  the previous review are dimmed.

## PR detail — `[number]/page.tsx`

```
[number]/page.tsx              thin entry, renders PrDetailView
└─ PrDetailView                [number]/_components/PrDetailView   (?tab, ?trace)
   ├─ PrDetailHeader           title, Run Review, tabs
   ├─ OverviewTab              [number]/_components/OverviewTab   (takes prId, prBody)
   │  └─ IntentCard            [number]/_components/IntentCard    summary, Recompute
   │     ├─ IntentScopeList    IN SCOPE / OUT OF SCOPE column (kind "in" | "out")
   │     └─ IntentSources      sources line; unavailable ones muted, reason in title
   ├─ DiffTab
   ├─ FindingsTab              [number]/_components/FindingsTab
   │  ├─ RunStatus             live log of in-flight runs (SSE)
   │  ├─ RunHistory            Timeline: runs and commits, newest first
   │  │  ├─ RunRow             one run; FindingsPopover with its tally + list
   │  │  └─ CommitRow          one commit
   │  └─ ReviewRunAccordion    one per review, newest first
   │     ├─ VerdictBanner      verdict, summary, score, cost
   │     └─ FindingsPanel
   │        ├─ SeverityCounters   counters; a click filters this run's list
   │        └─ FindingCard        one per finding
   └─ RunTraceDrawer           opened by ?trace=<run id>
```

A tab reads its own data: `FindingsTab` calls the review hooks itself and takes
only the PR id, the in-flight run ids and callbacks as props. Two components
that call the same hook share one cache entry, so this costs no extra request.

Three queries feed the tab, all keyed by the PR's id:

| Hook | Endpoint | Holds |
|---|---|---|
| `usePrReviews` | `GET /pulls/:id/reviews` | Reviews, each with its `findings`. |
| `usePrRuns` | `GET /pulls/:id/runs` | Run metadata: status, cost, tokens, score. No findings. |
| `usePrActiveRuns` | `GET /pulls/:id/runs/active` | Runs still running; polled every 4 s while non-empty. |

A **review** and a **run** are different records joined by `run_id`. Props are
named after what they carry (`reviews`, `prRuns`); mixing the two names has
already misled a reviewer agent once.

Run history and reviews are refreshed whenever the set of in-flight runs
changes, so with several agents each one appears as it finishes. That upkeep is
`useLiveRuns` in `src/lib/hooks/reviews.ts`, called once by `PrDetailView`; query
keys are built by `reviewKeys` there and are not written out in components.

Everything the tab shows about findings — the counters, the filter, the
timeline tally — is derived on the client from `usePrReviews`. Filtering sends
no request.

## PR detail — tab "Overview" and the Intent card

`OverviewTab` renders `IntentCard` first, then the description section only
when the PR has a body. The tab no longer returns nothing for an empty body, so
the card shows for a PR without a description.

`IntentCard` reads its own data with two hooks from `src/lib/hooks/intent.ts`:

| Hook | Endpoint | Notes |
|---|---|---|
| `useIntent(prId)` | `GET /pulls/:id/intent` | `staleTime: Infinity` (the report changes only through Recompute or a review run) and `retry: false` (a failed lazy compute must not call the model three times). The server classifies on the first read when nothing is stored. |
| `useRecomputeIntent(prId)` | `POST /pulls/:id/intent/recompute` | One model call. `onSuccess` writes the answer into the `intentKeys.pr(prId)` cache entry. |

The card handles its own states: a `Skeleton` while loading, an `ErrorState`
with a retry that refetches, and an `EmptyState` when the report has a blank
`intent`. The summary is shown in curly quotes added by the code; a
low-confidence `Badge` appears when `confidence` is `low`; the Recompute button
shows its loading state while the mutation is pending. All text is in
`messages/en/prReview.json` under `intent.*`. What the server does behind these
endpoints: `../../server/docs/intent-layer.md`.

## PR detail — tab "Overview" and the PR Brief

`OverviewTab` lays the PR Brief out in this order: `BriefBanner`, then a row
with `IntentCard` and `RiskAreas` in the left column and `BlastRadiusCard` on
the right, then `ReviewFocus`, then `BriefMissingInputs`, then the description.

```mermaid
flowchart TB
  Banner["BriefBanner"]
  subgraph Row["Row"]
    subgraph Left["Left column"]
      Intent["IntentCard"]
      Risks["RiskAreas"]
    end
    Blast["BlastRadiusCard"]
  end
  Focus["ReviewFocus"]
  Missing["BriefMissingInputs"]
  Desc["Description"]
  Banner --> Row --> Focus --> Missing --> Desc
```

The diagram reads top to bottom as the tab does. `RiskAreas` and `ReviewFocus`
render only while a brief is stored or generating; `BriefMissingInputs`
renders only when a brief is stored and no generation runs.

Data comes from `src/lib/hooks/brief.ts`:

| Hook | Endpoint | Notes |
|---|---|---|
| `useBrief(prId)` | `GET /pulls/:id/brief` | `retry: false`. Polls every 2 s (`BRIEF_POLL_MS`) only while `status` is `generating`, also after a reload in the middle of a run. |
| `useGenerateBrief(prId)` | `POST /pulls/:id/brief` | `onMutate` writes `generating` into the cache and keeps the stored brief. `onSuccess` writes the response. `onError` invalidates the view, so `last_error` and the previous brief come from the server. `toastErrors: false`: the banner words the error. |

The banner has four states, all from the `BriefView`: a skeleton while
`generating` (or before the first answer); a "Generate brief" button when there
is no brief; the brief with a refresh action; and an inline `role="alert"` error
from `view.last_error` (with "Not refreshed — showing the previous brief" when a
brief is still stored). The error comes from `view.last_error`, not from the
mutation, because the optimistic `generating` stays until the refetch returns.
When a completed review exists the banner reuses `VerdictBanner`, which has an
optional `actions` slot for the refresh button and the stale hint; the brief's
summary, cost and tokens replace the review's. Without a review the banner draws
its own block. Text is in `messages/en/brief.json`.

### Deep link into Files changed

A risk reference, a review-focus item or a blast caller opens the diff with
`?tab=diff&file=<path>&line=<n>` (`useBriefNavigation`, one `setMany` URL
update). A file that is not among the PR's changed files (a blast-only file)
does not navigate; the caller shows "File not in this PR's diff".

On the Files changed side, `DiffTab` parses the two params into a target
(`parseDiffTarget`) and passes it to `DiffViewer`.

- `SmartDiffGroup` opens when it holds the target file, also Docs and
  Boilerplate, which start closed.
- `FileCard` opens (`useTargetCard`), marks the target row with
  `data-target-line` and highlights it, then scrolls it into view
  (`useScrollToTarget`); scroll margins keep it under `--pr-header-h`. With no
  line, or a line that is not among the shown lines, it scrolls to the card.
- The open-on-link effect depends only on "this card is the target", so a second
  link into the same file does not reopen a card the user collapsed; the scroll
  still runs again.
- A line outside the shown lines shows a note. `DiffTab` reads the `brief`
  message namespace and passes the text down (`outsideNote`);
  `components/diff-viewer` never reads that namespace.

## Patterns

- **Styles** are co-located style objects (`styles.ts`, or module-level
  `CSSProperties` constants) passed to `style=`. Not Tailwind utility classes.
- **Colours** come from the UI-kit tokens (`var(--crit)`, `var(--text-muted)`,
  …). Severity colour, icon and label come from `SEV` in `@devdigest/ui`.
- **Text** lives in `messages/en/prReview.json` and is read with
  `useTranslations("prReview")`.
- **Severity is never colour alone**: a counter or tally always carries the
  count and a text label, visible or as `aria-label`.
- **A toggle is a real button** with `aria-pressed`; a level that cannot be
  chosen is `disabled`, not hidden.
- **A collapsible header is a real button** with `aria-expanded`
  (`ReviewRunAccordion`, the file header in the diff). An action that sits in
  the same header (delete) is a second button beside it, never inside it.
- **A popover in the list is `position: fixed`**, placed from the trigger's
  `getBoundingClientRect()`. The table card clips anything absolute inside a
  row. A fixed popover closes when the page scrolls.
- **A control inside `PRRow` stops click propagation** on its own root; the row
  itself navigates on click.
- **A rule a hook needs** (for example a polling interval that depends on the
  data) is a pure function exported next to the hook and tested there.

## Specs

- `../specs/001-severity-counters.md` — the counters and the filter.
- `../../server/specs/001-run-cost-badge.md` — run cost.
- `../../server/specs/002-pr-list-review-state.md` — FINDINGS column,
  "Reviewing…", timeline tally and the findings list.
