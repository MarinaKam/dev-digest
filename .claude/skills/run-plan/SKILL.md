---
name: run-plan
description: "Implements an approved Implementation Plan (docs/plans/<feature>.md, written by the implementation-planner agent): implementers along the plan's Depends-on DAG (in parallel by Owned paths in multi-agent mode), then architecture-reviewer and plan-verifier in parallel, then a bounded fix loop, then a report. Does not write specs or plans: spec-creator and implementation-planner are run separately by the user. Use when the user types /run-plan plan:<path>."
argument-hint: "plan:<docs/plans/<feature>.md> [mode:multi|single] [max-fix:<n>]"
disable-model-invocation: true
metadata:
  version: "2.0.0"
---

# Run plan

Implements one approved plan, fully autonomous: the user already reviewed the
spec and the plan by hand. The main session orchestrates every step; no agent
starts another writer. The user is asked only when the fix loop runs out or
an agent is blocked.

Not part of this command: `spec-creator` and `implementation-planner` (the
user runs them separately, before), and `test-writer` (switched off for now
to save tokens: tests come from the implementers, see Step 3).

Project conventions win: check commands come from the root `AGENTS.md`
"Verify a change" and the package `AGENTS.md`, never from memory.

## Arguments

| Token | Meaning | Default |
|---|---|---|
| `plan:<path>` | the approved plan, required | — |
| `mode:multi\|single` | overrides the plan's `Execution mode` | the plan's |
| `max-fix:<n>` | fix-loop rounds after review | `3` |

Without `plan:`, ask for it and stop.

## Rules for the whole run

- **No live app, no dev database.** Never open `localhost:3000` /
  `localhost:3001`, never run SQL, seeds or migrations against the
  development database. Every agent brief repeats this rule.
- **No e2e runs.** `npm run e2e:hermetic` is not part of this command; e2e ACs
  go to the user in the report.
- **No git writes** by any agent. The main session commits only when the user
  asks; it never pushes.
- **No `isolation: "worktree"`.** Implementers share the branch; Owned paths
  keep them apart.
- **Installs and migrations are the user's.** An agent's "Commands for the
  user" pauses the tasks that depend on it until the user ran them.
- **The plan is not patched here.** A wrong plan (a named file does not exist,
  a dependency is missing) stops the run; the user takes it back to the
  `implementation-planner`.
- **Filter command output** to the summary line and the failures before it
  enters this context.

## Step 1 — read and check the plan

Read the plan and the spec its `Spec:` line links. Stop with a list of
problems, and start nothing, when:

- the execution mode is neither in the plan nor in `mode:`;
- a task lacks `Owned paths`, `Depends-on`, `Covers` or `Acceptance`;
- `Depends-on` points to a later or unknown task, or forms a cycle;
- two tasks that can run at once list the same path, or one hotspot file
  (`server/src/platform/container.ts`, `server/src/modules/index.ts`,
  `server/src/adapters/mocks.ts`, `vendor/shared` and its mirror, the i18n
  message files) is owned by two such tasks.

## Step 2 — baseline

Note `git status --short`: files already changed before the run are not the
run's. Run the checks of every package the tasks' `Module` lines touch (unit
tests; integration tests when a task changes a route or a query and Docker is
available). Record what fails. Every agent receives it, and nothing in it is
"fixed" by this run.

## Step 3 — implement

A **wave** is the set of tasks whose `Depends-on` are all done.

- **multi-agent:** one `implementer` per task of the wave, all in one message;
- **single-agent:** one `implementer` runs one phase's tasks in DAG order; a
  fresh one per phase.

Each brief holds only: the task block as written; the plan `Decisions` it
cites and the contract shapes it consumes; the Owned paths of the tasks
running at the same time ("do not edit"); the baseline of its package; the
rules above. Never the whole plan.

**Tests are part of the task.** While `test-writer` is off, the brief also
carries the rows of the plan's `AC coverage` table that the task covers, with
the line "write the tests these rows name, inside your Owned paths". For a
`Type: ui` task that means React Testing Library tests next to the component
(`Name.test.tsx`) for the states and interactions its `Acceptance` lists;
`react-testing-library` goes into its skills. A UI task without such a test is
not done.

After each wave: compare `git status --short` with the wave's Owned paths (a
file outside them stops the run). `DONE` → done; `DONE_WITH_CONCERNS` → done,
concern recorded; `NEEDS_CONTEXT` / `BLOCKED` → its dependents wait, retry
once with the missing fact, then ask the user.

When all tasks are done, run the baseline checks once and compare. A new
failure goes to the `implementer` of the task that owns the failing file
before the review starts.

## Step 4 — review, in parallel

The **review set** = `git diff --name-only <base>` plus untracked files, minus
the files changed before the run. In one message:

- `architecture-reviewer` with the review set and one line of intent from the
  plan's `Overview`;
- `plan-verifier` with the plan path, the spec path, the base ref, the
  baseline, and "run the integration tests" when a task changed a route or a
  query.

## Step 5 — fix loop (at most `max-fix` rounds)

**Findings to fix:**

- architecture: every `CRITICAL` and `WARNING`;
- verification: every `missing` and `partial` row (a missing test included),
  every integrity finding;
- checks: every failure that is not in the baseline.

`info` / `cannot-verify` items and spec ambiguities are not fixed by an agent:
they go to the user in the report.

**One round:**

1. Group the findings by the task whose Owned paths hold the file. A finding
   outside every task's Owned paths goes to the user, not to an agent.
2. One `implementer` per group, in parallel (groups never share a file). The
   brief: the findings verbatim (rule, `file:line`, evidence), the task's
   Owned paths, "fix only these findings".
3. Run the baseline checks.
4. Re-run only the reviewers that reported findings, on the files this round
   changed, with the previous findings as "check these are fixed and nothing
   new broke".

**Stop the loop** when no finding is left, when a round did not lower the
number of open findings (no progress), or after `max-fix` rounds. Then show
the open findings and ask the user: **one more round / accept / abort**.

## Step 6 — report

```
## Run-plan result — <plan path>
Mode: <multi | single> · Tasks: <done>/<total> · Fix rounds: <n>/<max-fix>
Agents started: <agent × count, model>
Checks: <command → pass/fail vs baseline>
Verification: done N · partial N · missing N · cannot-verify N
Architecture: <verdict, open findings>
Open for the user: <findings outside Owned paths, cannot-verify, e2e ACs, concerns>
Commands for the user: <installs, migrations>
Next: doc-writer if needed → pr-self-review and fixes → UI check → your diff review → demo video → pr-self-review again → push
```

Never push. `pr-self-review` is the gate before the push: run it when the user
asks for a code review or before the push; its override stays the user's.
