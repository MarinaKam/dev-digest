# repo-intel — insights

Things learned while working on the indexer that the code does not show.

Append-only: add a new entry at the bottom of its section, never rewrite or
delete an old one. If an entry turns out to be wrong, add a new entry that says so.

Entry format, one line per entry:

```
- **YYYY-MM-DD** — <concrete, actionable insight>. Evidence: `path/file.ts:NN`.
```

Write an entry only if a reader can act on it without re-investigating, and
only if it is not obvious from reading the code.

## What Works
<!-- Approaches and solutions that proved effective here. -->
- **2026-11-28** — For a sample of a repo's style, spread ranked files across folders: on `MarinaKam/dev-digest` the top 12 by rank came from 6 folders (schema files and the PR list) and the model returned 20 one-folder rules, all at confidence 1.0; 24 files spread across folders came from 16 folders and gave architecture-level rules with calibrated confidence. Before the first index there is no rank, so `getConventionSamples` walks the clone. Evidence: `server/src/modules/repo-intel/service.ts:646`.

## What Doesn't Work
<!-- Failed approaches, dead ends and antipatterns, each with the reason it failed. -->
- **2026-12-12** — Do not put `POST /repos/:id/resync` behind a button that must report its result. `resyncRepo` returns `degraded` on a failed `git.sync` instead of throwing, and the job handler drops that result, so the job ends as `done`, and the client can only poll `index-state` until its timeout. Project Context Reindex calls `git.sync` inside the request and queues `REFRESH_JOB_KIND` after it, so a failure is a 502. Evidence: `server/src/modules/repo-intel/service.ts:165`, `server/src/modules/project-context/service.ts` (`reindex`).

## Codebase Patterns
<!-- Conventions and architecture decisions specific to this module. -->
- **2026-12-01** — `getBlastRadius` caps callers per changed symbol (`MAX_CALLERS_PER_SYMBOL`, best rank first, ties by file then line), not in total. It used to take the first 20 of one global rank-sorted list, so a low-rank symbol could lose all its callers behind a hot one. The cap applies after the declaring file's own references are dropped. Evidence: `server/src/modules/repo-intel/service.ts:394`.
- **2026-12-01** — `getBlastRadius` returns `degraded: false` for a `partial` index and can then return zero callers: `tryPersistentBlast` accepts `full` and `partial`, but a soft-budget run writes no `file_rank` or `file_facts`, and `getResolvedCallers` inner-joins `file_rank`. `partial` also covers a failed import graph and parse errors. A consumer must not read "no callers" as "nothing depends on it" without `getIndexState`; the blast route does, and shows the no-callers text only for `full`. Evidence: `server/src/modules/repo-intel/service.ts:330`, `server/src/modules/repo-intel/pipeline/full.ts:212`, `server/src/modules/repo-intel/repository.ts:530`.
- **2026-12-01** — `getBlastRadius` logs nothing, and without `allowFallback: false` its no-index path re-parses the clone. A consumer that must prove "read from the index" (the blast route does) logs it itself and passes `allowFallback: false`. Evidence: `server/src/modules/repo-intel/service.ts:243`, `server/src/modules/blast/service.ts:56`.
- **2026-12-06** — `getRepoFacts` reads at most 8 existing root manifests (fixed order, 64 KB head each, through `readCloneFileHead`) and returns all-empty lists with no clone, so index-derived parts (languages, folders, routes) are empty too. `IndexState.filesBounded` comes from `stats.bounded`; the incremental pass must copy it forward or a slice refresh silently resets it to 0. `rankOf(0.2, 0.5)` is `0.30000000000000004`: compare with `toBeCloseTo`. Evidence: `server/src/modules/repo-intel/service.ts` (`getRepoFacts`), `pipeline/incremental.ts` (`bounded`).

## Tool & Library Notes
<!-- Quirks and gotchas of dependencies and tooling. -->

## Recurring Errors & Fixes
<!-- Errors seen more than once, with the fix. -->

## Session Notes
<!-- What a session accomplished or decided, one line per point, under a `### YYYY-MM-DD` subheading. -->

## Open Questions
<!-- What was left unresolved or needs more investigation. -->
