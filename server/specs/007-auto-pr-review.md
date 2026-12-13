# 007 — Automatic PR review

Server only. No client change, no shared-contract change.

## Why

Today a review starts only when a person presses **Run review**, and its
findings stay in DevDigest: nothing calls `GitHubClient.postReview`
(`src/adapters/github/octokit.ts`), and `POST /repos/:id/poll` only syncs the
PR list ("it never triggers a review", `src/modules/polling/service.ts`).

The goal is a loop with an external fixer bot: the bot opens a PR, DevDigest
reviews it and posts the findings on the PR, the bot pushes fixes, DevDigest
reviews the push. For that loop to settle, a re-review after a push looks only
at the files that changed since the last review, and the same head commit is
never reviewed twice.

## What it does

When a pull request of an enabled repo is opened or gets a new head commit,
DevDigest runs every enabled agent on it, waits for the runs, and posts ONE
GitHub review on the PR: a summary body plus one inline comment per finding
that can be anchored to a diff line.

Two triggers, one code path (`AutoReviewService.reviewHead`):

1. **Poller (local mode, phase 1).** Every `AUTO_REVIEW_INTERVAL_MINUTES` the
   server syncs the PR list of each enabled repo and reviews every open PR
   whose head commit has not been auto-reviewed yet.
2. **Webhook (phase 2).** `POST /webhooks/github` receives the GitHub
   `pull_request` event (`opened`, `reopened`, `synchronize`) and reviews that
   PR at once. The poller stays as the fallback for missed deliveries.

## Configuration

| Var | Default | Meaning |
|---|---|---|
| `AUTO_REVIEW_INTERVAL_MINUTES` | unset (off) | Poll period, an integer 1–1440. Unset, empty or `0`: no poller. |
| `AUTO_REVIEW_REPOS` | unset (none) | Comma-separated `owner/name` list of repos that are auto-reviewed, or `*` for every imported repo. Applies to the poller and the webhook. Unset: nothing is auto-reviewed. |
| `GITHUB_WEBHOOK_SECRET` | unset | Webhook secret, read through `SecretsProvider` like every other secret, never `AppConfig`. Unset: the webhook route answers `404`. |

`AUTO_REVIEW_REPOS` is the cost guard: turning the poller on never reviews a
repo nobody named.

## Rules

1. **Which PRs.** A PR is a candidate when its repo is in `AUTO_REVIEW_REPOS`,
   its status is `open`, and its stored `head_sha` differs from its
   `auto_review_sha` (new column on `pull_requests`, NULL until the first
   auto-review).
2. **Exactly once per head commit.** Before any model call the service claims
   the head: `UPDATE pull_requests SET auto_review_sha = :head WHERE id = :id
   AND auto_review_sha IS DISTINCT FROM :head RETURNING id`. Only the caller
   that gets the row back reviews; a concurrent poll tick, a webhook delivery
   and a redelivery of the same event all lose the claim and do nothing. The
   claim is never released: a run that fails or a post that fails is not
   retried for that head (a retry could post the same findings twice). The
   next push is reviewed normally.
3. **Already reviewed by hand.** A PR whose `last_reviewed_sha` already equals
   its head (a person ran a review on that commit) is claimed and not
   reviewed again.
4. **No agents, no claim.** A workspace with no enabled agent claims nothing,
   so its PRs are reviewed once an agent is enabled.
5. **Fresh data before the review.** The service refreshes the PR detail from
   GitHub (files, commits, body; `PullsService.detail`) and fetches the PR
   head into the clone (`git.fetchPullHead`, best effort). A failed refresh
   fails that auto-review (it is logged; rule 2 applies).
6. **Full review the first time.** With no earlier review of the PR
   (`last_reviewed_sha` NULL) every file of the PR diff is reviewed.
7. **Changed files only after a push.** With an earlier review at
   `last_reviewed_sha`, the reviewed files are
   `git diff --name-only <last_reviewed_sha>..<head>` intersected with the
   files of the PR diff (`base...head`). The diff the agents see is the PR
   diff restricted to those files, so line numbers stay the PR's own and the
   inline comments can be anchored. When the old commit is gone (force push)
   or the name diff fails, the review falls back to the full PR diff and the
   run log says so. When the intersection is empty (only a rebase, or every
   changed file was reverted) nothing is reviewed and nothing is posted.
8. **Same runs as a manual review.** The runs are ordinary agent runs
   (`agent_runs`, trace, Live Log, findings, `last_reviewed_sha`); the PR page
   shows them like any other run. The Live Log of each run says that it was
   started automatically and, for rule 7, which files it covers.
9. **One GitHub review per head.** After every run has finished, the findings
   of all `done` runs are merged into one `Review` and turned into a
   `GitHubReviewPayload` by `toReviewPayload` from `reviewer-core` (the format
   the CI runner already posts), with the PR diff the agents saw, so inline
   comments land only on lines GitHub can resolve; a finding that cannot be
   anchored stays in the summary body. Each finding's title is prefixed with
   its agent's name. The body adds one line: full review, or "re-review of N
   changed file(s) since `<sha7>`".
10. **Always a comment.** The review event is always `COMMENT`, never `APPROVE`
    or `REQUEST_CHANGES`: GitHub refuses both on a PR opened by the token's own
    account, and a bot approval is not wanted. A run with zero findings still
    posts the summary ("No findings").
11. **A rejected review is retried once without inline comments.** If GitHub
    answers `422` to the review (a line it cannot resolve), the same body is
    posted once more with no inline comments. Any other failure is logged and
    not retried (rule 2).
12. **Nothing is posted when every run failed.** The failures are visible on
    the PR page as failed runs.
13. **The poller never overlaps itself.** A tick that starts while the
    previous one is still running is skipped. A tick handles at most
    `AUTO_REVIEW_MAX_PER_TICK` (5) PRs; the rest wait for the next tick. One
    repo whose sync fails does not stop the others.
14. **The poller does not run under `NODE_ENV=test`.** Tests call `tick()`
    directly with mocked GitHub, git and LLM adapters.

## Webhook (`POST /webhooks/github`)

15. **Signature first.** The route reads the raw request bytes (a
    `application/json` parser with `parseAs: 'buffer'`, registered only inside
    this module's plugin) and checks `X-Hub-Signature-256: sha256=<hex>`
    against `HMAC-SHA256(GITHUB_WEBHOOK_SECRET, raw body)` with
    `crypto.timingSafeEqual` after a length check. Missing or wrong signature:
    `401`, no body parsed, nothing logged from the body. The JSON is parsed
    only after the signature matches.
16. **Secret unset → `404`.** The route behaves as if it did not exist.
17. **Events.** `ping` → `200 {"ok":true}`. `pull_request` with action
    `opened`, `reopened` or `synchronize` → `202 {"accepted":true}` and the
    review runs in the background (GitHub waits at most 10 s). Any other event
    or action, a repo not in `AUTO_REVIEW_REPOS`, or a repo not imported →
    `202 {"accepted":false}`.
18. **The payload is a hint, GitHub is the truth.** Only `repository.full_name`
    and `pull_request.number` are used (Zod-validated). The head commit is
    read back from GitHub (list sync, then rule 1), never taken from the
    payload, so a replayed or forged-but-signed old delivery cannot make
    DevDigest review a commit that is not the PR's head. Redeliveries are
    harmless by rule 2.
19. **Limits.** Body limit 1 MiB; rate limit 60 per minute; no workspace
    context from the request: the repo is looked up by owner/name in every
    workspace that imported it.
20. **Local mode.** GitHub cannot reach `localhost`; a developer forwards
    deliveries with a tunnel (`smee`, `ngrok`). Without one the poller is the
    trigger.

## Out of scope

- Integration with the external fixer bot beyond posting in the existing
  `toReviewPayload` format.
- A UI for the settings above, or for the auto-review state of a PR.
- Storing the posted GitHub review id, or replying to / resolving earlier
  DevDigest comments.
- A cap on auto-reviews per PR (see Open questions).

## Open questions

- **Loop cap.** Rule 7 narrows each re-review, but a fixer bot and a reviewer
  that keep disagreeing on one file can still loop. A per-PR cap needs a
  counter column; proposed as a follow-up.
- **First enable on a busy repo.** Every open PR not reviewed at its head is a
  candidate, at most 5 per tick. Is that wanted, or should only PRs updated
  after the poller started be reviewed?
