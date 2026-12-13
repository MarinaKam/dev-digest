# `repo-intel` — the codebase indexer
<!-- updated from: server/src/modules/repo-intel/{types,service,constants}.ts, server/src/platform/clone-files.ts, pipeline/rank.ts -->

`repo-intel` reads a cloned repository **once on clone** (and incrementally on
fetch, keyed by file content hash) and turns it into queryable facts: symbols,
the import graph, a PageRank-based file importance score, and a compact **repo
map** (the project skeleton). On a review it is only **read** — the index is
already computed, so adding context to a prompt costs no analysis at request time.

This is **starter infrastructure**: it works from day 1 (the **Indexed** badge),
but you don't write it. Later milestones build features _on top_ of its facade —
Blast Radius (L04), Conventions samples (L02), Onboarding reading-path (L05),
the Phantom-API gate (L06) — by calling `repoIntel.*`, not by re-indexing.

## Pipeline

```mermaid
flowchart LR
  CLONE["git clone / fetch"] --> WALK["walk.ts<br/>discover source files"]
  WALK --> AST["ast-grep adapter<br/>symbols + references"]
  AST --> EDGES["import graph<br/>(dependency-cruiser)"]
  EDGES --> RANK["rank.ts<br/>PageRank + git hotness → file rank"]
  RANK --> MAP["repo-map.ts<br/>compact repo skeleton (cached)"]
  AST --> DB[("Postgres<br/>symbols · references · file_edges · file_rank · repo_map_cache")]
  EDGES --> DB
  RANK --> DB
  MAP --> DB
```

Full vs incremental indexing lives in `pipeline/{full,incremental}.ts`; an
unindexed or partially-indexed repo degrades gracefully (the facade returns empty
results rather than throwing).

## Facade (`repoIntel.*`)

Everything downstream reads through one facade (`service.ts`) so consumers never
touch the pipeline internals:

- `getRepoMap(repoId)` → the cached repo skeleton (fed into the **review prompt**).
- `getFileRank(repoId, files)` → importance percentile per changed file.
- `getCallerSignatures(repoId, files, limit)` → callers of changed symbols.
- `getBlastRadius(repoId, files, { allowFallback? })` → changed symbols and their direct callers (one hop), capped per changed symbol (`MAX_CALLERS_PER_SYMBOL`), best-ranked first. `allowFallback: false` skips the clone/ripgrep fallback and answers a degraded empty result (`flag_off` / `no_data`). Every result carries `limits` (used by L04).
- `getUnresolvedReferences(repoId, …)` → phantom-symbol detection (used by L06).
- `getConventionSamples(repoId, n, { spread? })` → up to `n` source files for convention extraction (L02, spec 004): top-ranked, or with `spread` ranked files spread across folders. Before the first index it walks the clone and spreads across folders; `[]` only without a clone.
- `getRankedFiles(repoId, n)` → `RankedFileRow[]` (`path`, `pagerank`, `hotness`, `rank`, `percentile`): the top `n` `file_rank` rows, rank descending then path ascending, with junk paths (`isJunkPath`) skipped. It reads `max(n * 10, 100)` rows (`RANKED_FILES_OVERFETCH`) so the skipping still leaves `n`. `[]` when `REPO_INTEL_ENABLED` is off or `n <= 0`. Used by the Onboarding Tour (reading path).
- `getRepoFacts(repoId)` → `RepoFacts` (`languages`, `manifests`, `dependencies`, `folders`, `commands`, `routes`): stack, structure, run commands and routes for the onboarding prompt. It reads a fixed list of root manifests (at most 8 existing files, 64 KB each, through `readCloneFileHead` in `src/platform/clone-files.ts`, which keeps the clone-path guard) and the index. Flag off, no clone or any failure gives empty lists; it never throws and never enqueues a job.
- `getTopFilesByRank(repoId, n, { exclude? })` and `getCriticalPaths(repoId)` (`string[][]`, chains of files) → the onboarding reading path and critical paths.

### `IndexState`

`getIndexState(repoId)` always answers. Fields: `repoId`, `status` (`full`, `partial`, `degraded`, `failed`), `filesIndexed`, `filesSkipped`, `durationMs`, optional `reason`, `lastIndexedSha`, `indexerVersion`, `updatedAt`, optional `degraded` / `degradedReason` (`flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`), `hasState` (true for a persisted row, false for the synthesised "never indexed" answer), `filesBounded` (files the walk cut off at the indexing cap, from `stats.bounded`) and `partialReason` (`soft_budget`, `graph_failed`, `parse_errors`, `no_files`; why a `partial` index is partial). Source: `types.ts`.

`rank = pagerank * (1 + hotness)` (`rankOf` in `pipeline/rank.ts`). Hotness is 0 for every file because the clone is shallow (`CLONE_DEPTH = 1`), so `rank` equals `pagerank` today.

In the starter, only `getRepoMap` / `getFileRank` / `getCallerSignatures` are
wired — into `modules/reviews/run-executor.ts`, which adds the repo map and a
high-blast-radius note to the prompt. Toggled by `REPO_INTEL_ENABLED` (global)
and a per-agent `repo_intel` flag.

## Routes

- `GET /repos/:id/index-state` — index status (drives the **Indexed** badge).
- `POST /repos/:id/resync` — enqueue a re-index.
