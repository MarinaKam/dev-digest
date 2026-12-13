---
name: run-plan
description: "Implements an approved Implementation Plan (docs/plans/<feature>.md, written by the implementation-planner agent) without stopping for the user, in a session started inside a sibling worktree: locked installs, implementers along the plan's Depends-on DAG (in parallel by Owned paths in multi-agent mode), then architecture-reviewer and plan-verifier in parallel, then a bounded fix loop, then commits, pr-self-review and the pull request. Does not write specs or plans: spec-creator and implementation-planner are run separately by the user. Use when the user types /run-plan plan:<path>."
argument-hint: "plan:<docs/plans/<feature>.md> [mode:multi|single] [max-fix:<n>]"
disable-model-invocation: true
metadata:
  version: "3.1.0"
---

# Run plan

Implements one approved plan, from the first install to the open pull request,
without stopping for the user. The user approved the spec and the plan before
the run, reviews the diff in the pull request and merges it. The main session
orchestrates every step; no agent starts another writer.

Not part of this command: `spec-creator` and `implementation-planner` (the
user runs them separately, before), and `test-writer` (switched off for now
to save tokens: tests come from the implementers, see Step 4).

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
  `localhost:3001`, never start the server or `scripts/dev.sh`, never run SQL,
  seeds or migrations against the development database. Every agent brief
  repeats this rule.
- **No e2e runs.** `npm run e2e:hermetic` is not part of this command; e2e ACs
  go to the user in the report.
- **Git writes by the main session only.** It commits, pushes the run's own
  branch and opens the pull request. Subagents make no git writes. Nobody
  merges into `main`, force-pushes or pushes another branch.
- **No worktree of its own for a subagent**, no `isolation: "worktree"`.
  Implementers share the run's worktree and branch; Owned paths keep them apart.
- **Only the locked install**, in the forms of the root `AGENTS.md` "Sibling
  worktrees". An install that changes a lock file, `pnpm db:generate` and
  `pnpm db:migrate` are the user's.
- **Env files stay closed.** Only when the plan names a tool that needs an API
  key, make the `cp -n` copy of "Sibling worktrees". Nobody opens, prints, greps
  or edits an env file, and only that tool loads it.
- **Decisions and spending limits come from the approved plan.** Do not ask
  again for what it decides, and leave to the user each step it gives to the user.
  A command that costs money (a model call included) runs only when the plan names
  it with a limit, and stays under that limit. A plan without such a limit, older
  plans included, runs as usual and makes no paid call.
- **The plan is not patched here.** A wrong plan goes back to the
  `implementation-planner`.
- **Filter command output** to the summary line and the failures before it
  enters this context.

## What stops a run

Only the cases below. Let the tasks that do not depend on the problem finish,
commit what passes its checks, do not push, and report (Step 8) with the exact
question or command for the user.

- The place or the plan fails Step 1; then nothing is started.
- The plan is wrong: a named file does not exist, a dependency is missing, or an
  agent changed a file outside its Owned paths.
- A spending limit of the plan is reached.
- A task is still `NEEDS_CONTEXT` or `BLOCKED` after one retry, or needs a
  command that is the user's (a migration).
- A dependency has to change, or a lock file changed.
- The fix loop ends with open findings (Step 6).
- The `pr-self-review` gate does not pass, or the branch needs a demo video
  (Step 7).

A guard that refuses a command is not worked around; it is reported.

## Step 1 — check the place and the plan

**The place.** The hooks take the project from the folder the session was started
in, so the session is started inside the sibling worktree; a later `cd` is not
enough. `git worktree list` names the main checkout first; the session's start
folder must be another entry, `../<repo>-<track>` next to it, on its own
`<type>/<slug>` branch, with the plan and its spec committed. In the main
checkout start nothing and give the user these commands, filled in (the plan must
be in `main` first; when the main checkout is on `main`, the first line is
`git pull --ff-only`):

```
git fetch origin main:main
git worktree add ../<repo>-<track> -b <type>/<slug> main
cd ../<repo>-<track>
claude
/run-plan plan:<path>
```

**The plan.** Read the plan and the spec its `Spec:` line links. Before the first
task, say it when the run cannot reach the pull request: the plan changes
`client/src/**` beyond tests (Step 7), or a task needs a command of the user.
Stop with a list of problems, and start nothing, when:

- the spec or the plan says it is a draft, or has an open question the tasks
  depend on;
- a step of the user, or an earlier plan, that the tasks depend on is not done;
- the execution mode is neither in the plan nor in `mode:`;
- a task lacks `Owned paths`, `Depends-on`, `Covers` or `Acceptance`;
- `Depends-on` points to a later or unknown task, or forms a cycle;
- two tasks that can run at once list the same path, or one hotspot file
  (`server/src/platform/container.ts`, `server/src/modules/index.ts`,
  `server/src/adapters/mocks.ts`, `vendor/shared` and its mirror, the i18n
  message files) is owned by two such tasks.

## Step 2 — install

Install each package whose checks the run needs and whose `node_modules` is
missing, one command per package, in the forms of the root `AGENTS.md` "Sibling
worktrees". `server` and `reviewer-core` compile each other's source and
`mcp-server` compiles the server's shared contracts, so for any of the three
install `server` and `reviewer-core` too. Do it before the first agent starts, so
two agents never install one package at the same time. After it,
`git status --short` must show no changed lock file.

The guard refuses the install once the package's `package.json`, lock file or
npm/pnpm config differs from `origin/main`. Any such change, in a plan too, is a
dependency change: the run stops and the install goes to the user.

## Step 3 — baseline

Note `git status --short`: files already changed before the run are not the
run's. Run the checks of every package the tasks' `Module` lines touch (unit
tests; integration tests when a task changes a route or a query and Docker is
available). Record what fails. Every agent receives it, and nothing in it is
"fixed" by this run.

## Step 4 — implement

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
once with the missing fact, then the run stops.

When all tasks are done, run the baseline checks once and compare. A new
failure goes to the `implementer` of the task that owns the failing file
before the review starts.

## Step 5 — review, in parallel

The **review set** = `git diff --name-only <base>` plus untracked files, minus
the files changed before the run. In one message:

- `architecture-reviewer` with the review set and one line of intent from the
  plan's `Overview`;
- `plan-verifier` with the plan path, the spec path, the base ref, the
  baseline, and "run the integration tests" when a task changed a route or a
  query.

## Step 6 — fix loop (at most `max-fix` rounds)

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

**End the loop** when no finding is left, when a round did not lower the
number of open findings (no progress), or after `max-fix` rounds. When findings
are still open the run stops: show them and ask the user **one more round /
accept / abort**.

## Step 7 — commit, gate, pull request

The main session does this itself.

1. Run the `engineering-insights` skill over what the run showed (agents' concerns, retries,
   review findings) and include its entries.
2. Commit the run's files, staged by path, as `<type>: <description>` commits,
   without an AI attribution line.
3. Run `pr-self-review`. Send what it finds to the owning `implementer`, commit
   and run it again, at most `max-fix` rounds. Its override is the user's
   decision: never add it to a command.
4. A branch that changes `client/src/**` beyond tests needs the UI check and a
   recorded demo video, and the project has no isolated app for them. Stop here,
   committed and not pushed, and hand both to the user.
5. Otherwise `git push -u origin <branch>` and open the pull request as in the
   root `AGENTS.md` "Homework pull requests", every section of the template filled
   in. "Not done / known limits" lists every open item of the report, with the UI
   check when the change reaches a route the UI calls.

## Step 8 — report

```
## Run-plan result — <plan path>
Pull request: <link | not opened: reason>
Mode: <multi | single> · Tasks: <done>/<total> · Fix rounds: <n>/<max-fix>
Agents started: <agent × count, model>
Checks: <command → pass/fail vs baseline>
Verification: done N · partial N · missing N · cannot-verify N
Architecture: <verdict, open findings>
Self-review: <verdict>
Paid calls: <none | amount of the plan's limit>
Open for the user: <findings outside Owned paths, cannot-verify, e2e ACs, UI check, concerns>
Commands for the user: <migrations, installs beyond the locked one>
Next: your review and merge of the pull request → cleanup → the next phase
```

## After the merge

A session cannot remove the folder it runs in. A session in the main checkout
cleans up, each line as a command of its own:

```
git fetch origin
git worktree remove ../<repo>-<track>
git branch -d <type>/<slug>
```

The guard refuses the removal while the branch is not merged or an ignored file
would be lost; name that file to the user. The next phase does not reuse the
folder: it gets a new worktree from the updated `main`, with the commands of
Step 1.
