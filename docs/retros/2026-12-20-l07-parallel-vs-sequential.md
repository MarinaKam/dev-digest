# L07: two features in parallel against one after the other

What the parallel development of Multi-Agent Review (track A, worktree `dev-digest-review`) and
Export to CI (track B, worktrees `dev-digest-ci` and `dev-digest-ciexport`) gave on 2026-12-20, by
calendar time and by tokens. The rows of the two tracks are in [ledger.md](ledger.md).

## Result

| | In parallel (measured) | One after the other (estimate) | Difference |
|---|---:|---:|---:|
| Spec to both builds green, clock time | 33 min 13 s | 57 min 29 s | 24 min 16 s saved (42%) |
| Whole run, clock time with an agent working | 77 min 04 s | 104 min 58 s | 27 min 54 s saved (27%) |
| Tokens, all sessions | 49,239,852 | 46,341,728 | 2,898,124 more (6.3%) |
| Tokens not served from cache | 2,881,424 | 2,661,618 | 219,806 more (8.3%) |

Parallel development bought calendar time and paid for it in tokens. The saving is largest where
the tracks were independent (spec, debate, build) and shrinks afterwards, because track B then had
to wait for the merge of track A and be moved onto it.

## Per track

| Track | Sessions | Tool calls | Tokens | Not from cache | Agent working time | Window | Parallelism |
|---|---:|---:|---:|---:|---:|---:|---:|
| A: Multi-Agent Review | 12 | 207 | 23,426,332 | 1,276,041 | 49 min 06 s | 19:38:29 to 20:40:41 | 0.81 |
| B: Export to CI | 17 | 243 | 25,813,520 | 1,605,383 | 67 min 47 s | 19:38:29 to 22:34:41 | 0.39 |
| A and B, spec to builds green | 7 | 172 | 22,539,266 | 1,055,983 | 56 min 20 s | 19:38:29 to 20:11:42 | 1.70 |

Parallelism is the sum of session time divided by the window. Inside one track it is below 1: the
stages run one after another and the track waits between them (track B waited 36 minutes for the
merge of track A). Across the two tracks, in the stage where both ran, it is 1.70.

## What the parallel run cost

- One port session moved the finished track B onto the merged main: 9 min 46 s, 12 tool calls,
  947,260 tokens. The overlap behind it: two files both tracks had changed (`nav.ts`,
  `reviews/repository.ts`, merged by hand) and one migration number both had taken (regenerated
  as `0021`).
- One more full self-review of track B on the new branch: 2 min 09 s, 18 tool calls, 1,950,864
  tokens. The feature had already been reviewed on its first branch.

Together 2,898,124 tokens (219,806 not from cache) and 11 min 55 s. A run of one feature after the
other would not have needed either session: track B would have been built on the merged track A.

## How the numbers were made

- Source: the Codex session logs of 2026-12-20, one log per session, grouped by the worktree the
  session ran in. Start and end are the first and the last timestamp of a log, the tokens are its
  last cumulative token count, and a tool call is one call item of the log.
- "Clock time with an agent working" is the union of the session intervals, so two sessions that
  ran at the same time count once.
- The estimate for one after the other is the clock time of track A alone plus the clock time of
  track B alone, minus the two sessions above. It is an estimate, not a measurement: the run was
  not repeated in sequence.
- "Spec to both builds green" compares the measured 33 min 13 s with the sum of the two chains
  (A 24 min 16 s, B 33 min 13 s).

## Limits

- The orchestrating Claude session (briefs, checks, git) is not in these numbers: its journal is
  not split by track. The time the user spent on reviews and merges is not measured either.
- The runner package (`chore/agent-runner`, 7 sessions, 3,603,362 tokens) was built in the same
  window as a prerequisite and is counted in neither track.
- Track B has 17 sessions here and 15 in the ledger. The ledger row was written before the last
  three demo fixes and counts one runner session with the track. Its token cell for the four
  stage sessions is input only (12,247,607); with output the stage sessions are 12,329,369.
- One evening and one pair of features. The share of the saving depends on how much the features
  overlap: here two files merged by hand and one migration number.
