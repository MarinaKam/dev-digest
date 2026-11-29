# 005 — Repo access problems

Spans `server/` (repo DTO, shared contract, schema) and `client/` (Pull
Requests page, repo switcher). Number 005: 004 is taken on another branch.

## Why

A private repository was added while the GitHub token in Settings had no access
to it. The clone job failed with git 403 ("Write access to repository not
granted"), the PR list sync got GitHub 404, and the web app showed only
`main · not synced` in the repo switcher and "No pull requests" on the list.
Nothing said that the repository is unreachable, why, or what to do.

## Where it is shown

| Screen | Place | Shows |
|---|---|---|
| Pull Requests of the repo | in place of the PR table, its toolbar and the "N open · N need review" counts (rule 8) | a banner: what happened, why, what to do, **Retry** and **Open Settings** |
| Repo switcher | subtitle of the active repo | `main · ⚠ <short label>` in the warning colour, instead of `synced` / `not synced` |
| Repo switcher menu | right side of the repo's row | the same short label |

## Rules

1. **The server says the code, never the cause text.** The DTO carries a code
   (`no_access`, `not_found`, `auth_failed`, `network`, `unknown`) and when it
   was seen. Raw git output, GitHub messages and anything token-like stay on
   the server (the job's `error` column is already redacted, spec of
   `src/platform/redact.ts`).
2. **Two sources.** The latest `clone` job of the repo (`jobs`, kind `clone`,
   `payload.repoId`) and the latest PR-list sync from GitHub
   (`PullsService.list`).
3. **Clone failure is classified from the stored, redacted git output**, at
   read time:
   - `auth_failed`: `returned error: 401`, `Authentication failed`,
     `could not read Username` (no token, or a token git cannot use),
     `Invalid username or password`, `Bad credentials`.
   - `no_access`: `returned error: 403`, `Write access to repository not
     granted`, `Permission to … denied`.
   - `not_found`: `Repository not found`, `returned error: 404`.
   - `network`: `Could not resolve host`, `Failed to connect`,
     `Connection timed out|refused`, `Operation timed out` (the job timeout),
     `Network is unreachable`, `returned error: 5xx`.
   - anything else: `unknown`. Checked in this order.
4. **PR-sync failure is classified from the GitHub HTTP status**: 401 →
   `auth_failed`; 403 → `no_access` (a 403 that says "rate limit" →
   `unknown`); 404 → `not_found`; 5xx or no status with a network error code
   or message → `network`; else `unknown`.
   GitHub answers 404, not 403, for a private repository the token cannot see,
   so a 404 alone cannot tell "deleted" from "no access"; `not_found` text
   names both. When the clone also failed (rule 6) the more specific clone code
   wins, which gives `no_access` for the case in "Why".
5. **A successful sync clears the sync problem; a new clone job replaces the
   clone state.** A problem therefore disappears on its own once the token is
   fixed and the user retries.
6. **One problem per repo.** When both sources have one, the more specific
   code wins: `auth_failed` > `no_access` > `not_found` > `network` >
   `unknown`; on a tie the newer one.
7. **`clone_status`** comes from the latest clone job: `queued` → `pending`,
   `running` → `cloning`, `done` → `ready`, `failed` → `failed`. A repo with no
   clone job is `ready` when it has a clone path, otherwise `none` (seeded demo
   repos; nothing is in flight, so nothing to wait for).
8. **One response decides between the banner and the list.** When the
   PR-list sync fails with an access code (`no_access`, `not_found`,
   `auth_failed`), `GET /repos/:id/pulls` lists nothing: it records the sync
   problem (rule 5) and answers `424` with
   `{ error: { code: 'repo_access_problem', message, details: { code, source:
   'pr_sync', at } } }`, where `at` is the `sync_problem_at` just stored. The
   Pull Requests page then shows the banner in place of the table, its toolbar
   and the "N open · N need review" counts; the banner says the pull requests
   will show again once GitHub access works, and the sidebar "Pull Requests"
   badge is hidden. A `network` or `unknown` failure is passing: the stored PRs
   are served with `200` as before. With no GitHub token at all nothing is
   synced and the stored PRs are served. The stored PRs and their review
   history stay in the database either way; the next working read lists them
   again by itself (rules 5 and 12).
   On the page, a `pr_sync` problem comes only from that response, never from
   the repos query: the response is checked before the data, because after a
   refused re-read the query still holds the last list. A `clone` problem on
   the repo DTO is shown from the repos query, as nothing else reports it: in
   place of the list when the read was refused too (its code is the more
   specific one, rule 6), and above the list when the read worked, since that
   list is fresh. A refused read is not retried by the client.
9. **Retry** calls `POST /repos/:id/refresh` (re-enqueues the clone), then the
   repos list and the PR list are read again. While `clone_status` is
   `pending` or `cloning` the repos list is re-read every 3 seconds, so the
   banner goes away or changes without a reload.
10. **The repo switcher follows the PR-list read without a second read.** A
    refused read writes its problem onto the repo in the client's repos cache.
    A working read re-reads the repos only when the cached repo shows a
    problem, because the server has cleared it and may have enqueued a clone
    (rule 12). Both happen inside the PR-list query, not in an effect.
11. **No token value, no URL with credentials, no git output reaches the
    client.** Only the code and the time.
12. **A GitHub call that works retries a stale failed clone, once.** When the
    PR-list sync (`PullsService.list`) or a poll (`POST /repos/:id/poll`)
    succeeds for a repo whose latest clone job failed with `no_access`,
    `not_found` or `auth_failed`, the
    server enqueues a clone the way Retry does (`RepoService.refresh`'s
    enqueue; other modules reach it as `container.repos`). The latest clone
    job is then the new one, so the same read already reports
    `clone_status: pending` and `access_problem: null`, and rule 9's polling
    shows the outcome. Why: the token was fixed, the PRs appear, but the old
    clone failure kept the banner up until a manual Retry.
    **An existing clone does not stop the retry.** A clone job on a repo that
    is already cloned is a re-fetch (`git fetch` into the copy); when it fails
    for access, the failure is as stale as a failed first clone once GitHub
    works again. An earlier version skipped repos with a `clone_path`, and a
    re-fetch that failed while the token was broken kept the banner up forever
    after the token was fixed.
    **Loop guard.** No retry while a clone job of the repo is queued or
    running, or after a `network` or `unknown` failure. The automatic retry carries `trigger: 'access_restored'` in its job
    payload, and a failed job with that trigger is never retried
    automatically again: the banner comes back with the new code and stays
    until the user retries. So a token that can list PRs but not read the
    contents (sync works, clone gets 403) costs one extra clone, not one per
    page load. Concurrent reads of one repo are serialised in memory in the
    one `container.repos` instance (single API instance, see `CLAUDE.md`).
    A failure to enqueue is logged and never fails the read or the poll.

## Texts

The short label is shown in the switcher; title, body and steps on the page.
`{repo}` is `owner/name`.

| Code | Short label | Title | Why |
|---|---|---|---|
| `no_access` | no access | DevDigest can't read {repo} on GitHub | The GitHub token in Settings has no access to this private repository. |
| `not_found` | not found | GitHub can't find {repo} | The repository was renamed or deleted, or it is private and the GitHub token in Settings can't see it. |
| `auth_failed` | token rejected | GitHub rejected the token | The GitHub token in Settings is missing, invalid or expired. |
| `network` | unreachable | DevDigest can't reach GitHub | The network or GitHub is unavailable right now. |
| `unknown` | sync failed | DevDigest couldn't sync {repo} | GitHub returned an error DevDigest doesn't recognise. The server log has the details. |

What to do: for `no_access` and `not_found`, "Give the fine-grained token
access to this repository with Contents: Read and Pull requests: Read and
write, then retry."; for `auth_failed`, "Create a new fine-grained token with
Contents: Read and Pull requests: Read and write, save it in Settings, then
retry."; for `network` and `unknown`, "Retry in a moment."

## API changes

`Repo` (`GET /repos`, `POST /repos`) gets two required fields:

- `clone_status: 'none' | 'pending' | 'cloning' | 'ready' | 'failed'` — rule 7.
- `access_problem: null | { code, source: 'clone' | 'pr_sync', at }` — rules
  1–6; `at` is ISO 8601.

**Why on the repo, and why persisted.** The problem belongs to the repository,
not to one PR, and it must reach the switcher on every screen, not only the PR
list. The PR list contract (`PrMeta[]`) stays as it is: a wrapper object would
break every caller, and a response header would be invisible to the repos
query that the switcher reads. A refused sync is an error response instead
(rule 8): `424 Failed Dependency`, because the request and the server are fine
and the GitHub call it depends on failed. Not `5xx`, which says the server
broke and which the web app toasts; not `409`, a conflict with the resource's
own state. The clone state needs no new storage: the
`jobs` table already holds the latest clone job and its redacted error. The
PR-sync outcome is not a job and nothing stores it, so the `repos` table gets
two nullable columns, `sync_problem` (the code) and `sync_problem_at`, written
only by `RepoRepository` (the owner of `repos`); `PullsService` writes through
`container.reposRepo`. Migration `0014` (generated). The owner runs
`pnpm db:migrate`.

## Out of scope

Telling "private" from "deleted" on a 404 (needs another GitHub call), an
access check when the repo is added, the PR detail page, the index/refresh
jobs of repo-intel.

## Known limits

- Rule 12's guard against two concurrent reads is in memory: with more than
  one API instance two reads could enqueue two clones (harmless, the second
  clone overwrites the first). The PR detail and review-comment reads do not
  trigger rule 12; they need a PR that a working list read stored first.
- While the automatic retry runs, nothing on the page says "cloning": the PR
  list that the working sync returned takes the banner's place.

- A clone job left `queued`/`running` by a crashed or restarted server keeps
  `clone_status` at `pending`/`cloning`, and the web app keeps re-reading the
  repos list every 3 seconds while that page is open. Jobs are not reaped on
  boot today.
- A sync problem is recorded only by the PR-list read (`GET /repos/:id/pulls`),
  not by `POST /repos/:id/poll`, whose error already reaches its caller.
- Rule 10 runs wherever the PR list is read (the Pull Requests page, the PR
  detail page and the app shell, for the active repo). The switcher warning of
  another repo refreshes on the next repos read.
- A passing (`network`, `unknown`) sync problem shows in the switcher only
  after a repos read; the Pull Requests page shows no banner for it and lists
  the stored PRs.
- The PR detail page reads the list too; after a refused read it keeps the
  last list the query holds. The page itself is out of scope.
- While a clone is in flight Retry is disabled, so a clone job stuck in
  `running` (first limit) also keeps Retry disabled. The list toolbar's
  Refresh is hidden with the list (rule 8), so the page has no other retry
  then; the 60 s PR-list poll and a window refocus still re-read the list.
- The shell's `synced` / `not synced` label is still English in the UI kit;
  only the new warning label is translated.
