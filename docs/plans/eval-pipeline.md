# Eval Pipeline — Implementation Plan

## Overview
A user turns an accepted or dismissed finding, or a pasted diff, into a reviewed
eval case, runs an agent on the frozen set of its cases, and reads recall,
precision, grounding pass rate, invalid citations and cost. Two runs can be
compared (metrics, configuration, word diff of the prompt). A new Evals tab in
the agent editor and an Eval Dashboard in the sidebar show the same data. All
scoring is plain code.

The same branch carries the two other extra tasks of the homework: an eval of our own
skill `onion-architecture` (P3.1-P3.3) and a command hook that runs tests before
`git push` (P3.8-P3.10).

Spec: `specs/eval-pipeline.md` (SPEC-2026-12-12-eval-pipeline, approved by the user). The
spec wins over this plan. P3.1-P3.3 and P3.8-P3.10 are specified by
`docs/plans/eval-pipeline/hw-requirements.md`.

## Execution mode
multi-agent — set by the user — an unattended `/run-plan` night run in the sibling
worktree `../dev-digest-l06-homework`, branch `feat/l06-homework`. 18 tasks in 6
waves; server and client are independent after T1.

**The run goes on to the pull request** (user, 2026-12-12). After `pr-self-review`
passes, the main session works through the "Finish phase". For this run only, that
replaces Step 7.4 of `/run-plan` and the rule of `AGENTS.md` that a worktree run with a
`client/src/**` change stops before the push. The user reviews the diff in the pull
request. Nobody merges.

### Permissions of the main session, this run only
| Allowed (user, 2026-12-12) | Not allowed |
|---|---|
| Main folder on the code of this branch | Commits or edits in the main folder |
| A dump, then `pnpm db:migrate` on the development database | Any other SQL write, `db:seed`, a restore |
| Create, edit, delete eval cases and runs in the app | Deleting anything this session did not create; "Remove repo", "Delete agent", "Delete review" |
| Paid model calls up to **$2 in total**, only in F6 to F9 | A DevDigest review of any pull request |
| Change and restore the prompt of the Security Reviewer | Leaving a changed prompt behind |
| Push this branch, open the pull request | Merge, force push, any gate override |

A subagent never touches the app, the database or a model.

### Start conditions, answered by the user before the run
| # | Question | Answer | Without an answer |
|---|---|---|---|
| Q1 | May the 10 curated cases be loaded with the proposed labels, before the user confirms them? They stay marked "proposed" in the pull request | **YES** (user, 2026-12-12: "do what it takes to finish the homework completely"). The user checks the labels in the pull request | Not loaded. F1 to F5 run, F6 to F9 wait; the branch is committed, not pushed |
| Q2 | May the skill regression series run: 75 model sessions, at most 120, on the Claude subscription? | **YES**, up to 120 sessions (user, 2026-12-12) | Only the one pre-approved run: 5 sessions (6 with a repeated judge answer). P3.3 stays open in the pull request |
| Q3 | May the session press Accept on one finding and Dismiss on another for the video? The app has no undo for it | **YES** (user, 2026-12-12) | It uses findings that already have a decision, and films no Accept or Dismiss |
| Q4 | May the session start `pnpm dev` in the main folder when the app does not answer? | **YES** (user, 2026-12-12) | It does not; the Finish phase stops at F4 |

### Rules every implementer brief repeats
- No paid call: no real model or provider, no model-backed run in `evals/`. Tests use a
  scripted `LLMProvider`. Spending limit of the tasks: $0.
- No live app: never open `:3000` / `:3001`, never start the server, the client or
  `scripts/dev.sh`, never run SQL, `db:migrate`, `db:seed` or `eval:load-cases`.
  The database of a test is its own Testcontainers Postgres.
- No new dependency, no lock file change, no `db:generate`, no edit of
  `server/src/db/schema/**`, `server/src/db/migrations/**` or `server/package.json`.
  If one of them is wrong, report `BLOCKED`.
- No edit of `.claude/settings.json`, `.claude/hooks/**` or any `SKILL.md`.
- Env files stay closed. No tool of this run needs an API key, so no env copy is made.
- No git writes, no worktree, no `isolation`. Scratch files only in `mktemp -d`.
- Client files: at most 150 lines and complexity 15 per function, named React
  imports, only `import type` from `@devdigest/shared`, tests with `fireEvent`
  (`user-event` is not installed).

## Decisions

Binding user decisions are in `docs/plans/eval-pipeline/hw-requirements.md`, section 8
(D1-D21, among them: do not copy the finished course version in `upstream/*`); the later
ones of 2026-12-12 are in "Execution mode" and win over it. Technical ones:

- **D-P1 Data.** `eval_runs` is one row per run with `config_snapshot` and
  `cases_snapshot`; `eval_run_results` is one row per case and trial, `case_id`
  without a foreign key. List queries never select the two snapshots.
- **D-P2 Owner.** `eval_cases.owner_id` gets a foreign key to `agents` with cascade,
  because only agents own cases now (AC-50). A skill owner later needs its own column.
  `owner_kind` keeps both values. The template column `input_files` stays, unused.
- **D-P3 Dataset version.** A table `eval_datasets (agent_id PK, workspace_id, version)`,
  written only by the eval repository; a counter on `agents` would break table
  ownership. No row reads as version 0. Every write of the set and every run start
  first does `insert ... on conflict do nothing`, then `select ... for update` on it.
- **D-P4 Outdated outcome.** `eval_cases.content_version` is the dataset version at
  the last content change. An outcome is outdated when it is greater than the
  `dataset_version` of the run that gave it (AC-14).
- **D-P5 One run per agent.** A partial unique index on `eval_runs (agent_id)` where
  `status = 'running'` backs the lock (AC-26).
- **D-P6 Task line.** `taskLine` needs a PR number and an author, which a case does
  not hold and AC-24 does not allow. `_shared/review-task.ts` holds the fixed
  instructions once; `taskLine` stays byte-identical and `evalTaskLine(title)` adds
  only the wrapped title (no title sentence when it is empty).
- **D-P7 Diff slicing.** `sliceDiff` of reviewer-core matches a path by substring.
  The eval module has its own exact slicer: split the raw text at lines starting with
  `diff --git`, parse each block, keep the block whose parsed path equals the file.
  `sliceDiff` and the engine are not changed.
- **D-P8 Covered lines.** Case validation uses `hunk.newLineNumbers` limited to
  `newStart <= n < newStart + newLines`. The parser counts the empty string after a
  final newline as one more context line, so the raw list is one line too long.
  A hunk with `newLines = 0` covers nothing.
- **D-P9 Headerless diffs.** Without `diff --git` lines the parser merges a multi-file
  paste into the last file. A parsed file whose hunks carry another `hunk.file` is
  refused: field `input_diff`, "separate the files with diff --git lines".
- **D-P10 Execution.** In-process background run; a pool of 3 trials, trial-major order
  (trial 1 of all cases, then trial 2). Not `container.jobs` (120 s, then 2 retries).
- **D-P11 Cost.** `cost_usd` is the sum of the known costs, `null` when none is known;
  `cost_complete` is false when an ended or interrupted trial has no cost. A run without a
  model call has `null` and `true`. UI: `null` + false is "unknown", `null` + true is
  "—", a sum with false is marked "incomplete".
- **D-P12 Failed run.** The contract numbers `findings_kept`, `invalid_citations`,
  `cases_passed` are 0 in a running or failed run; the UI shows "—" for every metric of
  a run that is not `done` or `partial`.
- **D-P13 Loading curated cases** is one transaction; each added case raises the version
  by 1, so nothing is stored when one case is invalid.
- **D-P14 Contracts in place.** New shapes replace the unused template ones in
  `eval-ci.ts`; the old ones leave `knowledge.ts`. No new contract file.
- **D-P15 Chart.** `LineChart` keeps Recharts. The points get real `<button>` elements
  over the plot, so the tooltip works by mouse and keyboard and can be tested in jsdom.
- **D-P16 Skill eval.** Four cases of `onion-architecture`, threshold 1.0. Three are
  decided by code only (`grounding`), one also asks the judge. The weakened rule is rule 4,
  "A module writes only its own tables": it is a rule of this skill, not general knowledge,
  so its loss can show. Two cases depend on it, two do not and should stay green.
- **D-P17 Push hook.** A separate command hook next to the review gate, not a part of it:
  the gate stays portable and runs no tests. Its fixed command is the server unit suite:
  `server/node_modules/.bin/vitest run --exclude **/*.it.test.ts`, started without a shell.
  It holds the scoring, snapshot, curated and contract mirror tests and needs no Docker,
  database or key, so a stopped Docker cannot block a push.
- **D-P18 Hook before the night.** The hook is built and wired in Step 0a, while the user is
  there. A settings entry that names a missing file would block every shell command, and an
  unattended session may be refused a change of its own settings.

## P3 coverage
| Item | Where | Proof |
|---|---|---|
| P3.1 | T18 | 4 cases in `evals/skills/onion-architecture/`, each with its commit |
| P3.2 | T18 | 3 cases without a judge; `evals/src/cases/onion-architecture.test.ts` |
| P3.3 | F2 | three series, `eval:delta`, `evals/docs/onion-architecture-regression.md`; depends on Q2 |
| P3.4 | T9, T14 | AC-8 to AC-11 |
| P3.5, P3.6, P3.7 | T3, T15, T10 | AC-44, AC-46 to AC-49 |
| P3.8 | Step 0a | `push-test-gate.test.mjs`: a failing suite gives `deny` |
| P3.9 | Step 0a | same test: fixed argument list, filtered environment, no test output in the reason |
| P3.9a | Step 0a | "What the template examples are", below |
| P3.9b | Step 0a | `pr-self-review` stays the separate review check; the test gate does not replace it |
| P3.10 | F13 | one real denial from the hook's log, or "open" in the pull request |

### What the template examples are
The course refs hold hook examples of two kinds; our hook follows the second and fixes what
it leaves open.
1. **Prompt hooks**, commit `22f13853`: `PreToolUse` on `git push`, a text that tells the
   model to run `pr-self-review`, and next to it a commented-out `Stop` hook for insights.
   `222b41ea` removed the comment, so the L06 lab ref (`upstream/Lesson-06-lab-finish`) shows
   only the first. These two are most likely "the two ready examples"; that is an inference.
2. **Command hooks**, `db723022` (`check-gate.sh`, checks a recorded verdict) and `dab9de0e`
   (`pre-push-gate.sh`, runs type check and tests of the touched packages). Both let the push
   through on an internal error and have an environment override; the second prints the last
   40 lines of the output. Ours fails closed, has no override and prints no test output.

## AC coverage
| AC | Tasks | Test that proves it |
|---|---|---|
| AC-1 | T12 | `FindingCard.test.tsx`: undecided finding, button disabled, hint in the accessible description |
| AC-2 | T4, T9, T12 | `eval-helpers.test.ts` (draft type, name); `CaseEditorModal.test.tsx` (both previews) |
| AC-3 | T9, T14 | `CaseEditorModal.test.tsx` (cancel sends nothing); `eval.it.test.ts` (draft GET stores nothing) |
| AC-4 | T9 | `CaseEditorModal.test.tsx`: confirmation label and note for `must_not_flag` |
| AC-5 | T4, T9, T14 | `eval-helpers.test.ts` (`a.ts` next to `a.tsx`); `eval.it.test.ts` (one file, head commit) |
| AC-6 | T11, T14, T12 | `eval.it.test.ts`: 409 `finding_not_in_diff`; `FindingCard.test.tsx`: message, no save |
| AC-7 | T11, T14, T12 | `eval.it.test.ts`: review without agent, deleted agent; `FindingCard.test.tsx` |
| AC-8 | T9, T14 | `CaseEditorModal.test.tsx` (files of the pasted diff offered); `eval.it.test.ts` |
| AC-9 | T4, T9 | `eval-helpers.test.ts`; `CaseEditorModal.test.tsx`, `CaseList.test.tsx` ("whole file") |
| AC-10 | T4, T9, T14 | `eval-helpers.test.ts` (each refusal); `eval.it.test.ts` (422, field, nothing stored); field error in the modal test |
| AC-11 | T7, T9, T14 | `eval.it.test.ts`: 409 `eval_case_name_taken`; modal test shows it at the name |
| AC-12 | T7, T9, T14 | `eval.it.test.ts` (PUT then GET); `CaseEditorModal.test.tsx` (edit mode) |
| AC-13 | T4, T7, T9 | `eval-helpers.test.ts` (outcome); `CaseList.test.tsx` (each outcome, 2 of 3 trials) |
| AC-14 | T7, T9 | `eval.it.test.ts`; `CaseList.test.tsx` |
| AC-15 | T5, T9 | `eval-metrics.test.ts`; `CaseList.test.tsx` ("3 / 5 passing", "6 cases") |
| AC-16 | T7, T9, T14 | `CaseList.test.tsx` (confirm); `eval.it.test.ts` (old run unchanged) |
| AC-17 | T7, T14 | `eval.it.test.ts`: 0, then +1 per change |
| AC-18 | T4, T7 | `eval-helpers.test.ts` (each content field); `eval.it.test.ts` |
| AC-19 | T4, T7 | `eval-helpers.test.ts` (each label field, no change); `eval.it.test.ts` |
| AC-20 | T8 | `RunEvalsButton.test.tsx`: N calls, cancel sends nothing, what is not sent |
| AC-21 | T7, T14 | `eval.it.test.ts`: every snapshot field in the detail |
| AC-22 | T11, T14 | `eval-snapshot.test.ts`; `eval.it.test.ts` (edit case, prompt, skill during a gated run) |
| AC-23 | T11, T14 | `eval.it.test.ts`: linked and enabled, in link order |
| AC-24 | T2, T11 | `eval-snapshot.test.ts`: captured messages; `reviews-task-line.test.ts`: `evalTaskLine` |
| AC-25 | T7, T8, T14 | `RunEvalsButton.test.tsx`; `eval.it.test.ts`: 409 `eval_no_cases` |
| AC-26 | T7, T14 | `eval.it.test.ts`: two POSTs at once, one 409 |
| AC-27 | T5, T8 | `evals.test.tsx` (poll rule, refetch at the end); `RunHistory.test.tsx` ("12 / 30") |
| AC-28 | T4, T11 | `eval-scoring.test.ts`; `eval-snapshot.test.ts` |
| AC-29 | T11 | `eval-snapshot.test.ts`: one failing trial, redacted reason, the others answered |
| AC-30 | T11 | `eval-snapshot.test.ts`: provider missing, zero calls |
| AC-31 | T7, T14 | `eval.it.test.ts`: a new `buildApp` ends a running run, results and cost stay |
| AC-32 | T4 | `eval-scoring.test.ts`: six overlap cases |
| AC-33 | T4 | `eval-scoring.test.ts`: both types, whole file |
| AC-34 | T4 | `eval-scoring.test.ts`: 2 of 3; error without a failed trial |
| AC-35 | T4 | `eval-scoring.test.ts`: the worked example of the spec |
| AC-36 | T4, T5, T3, T8 | `eval-scoring.test.ts` (null); `eval-metrics.test.ts` ("n/a"); `LineChart.test.tsx` (gap) |
| AC-37 | T4, T11 | `eval-snapshot.test.ts`: calls = cases x trials; scoring tests have no provider |
| AC-38 | T8, T13, T15 | `RunHistory.test.tsx` (all columns); `EvalDashboardView.test.tsx` |
| AC-39 | T4, T10 | `eval-scoring.test.ts` (labels); `RunDetailModal.test.tsx` |
| AC-40 | T13 | `EvalsTab.test.tsx`: metrics, loading, error, no cases, no runs; tab key in `TABS` |
| AC-41 | T8 | `RunHistory.test.tsx`: only done/partial, third replaces the oldest |
| AC-42 | T5, T10 | `eval-metrics.test.ts` ("▲ 4 pt"); `CompareRunsModal.test.tsx` |
| AC-43 | T5, T10 | `word-diff.test.ts`; `CompareRunsModal.test.tsx` (config, skills, "no change") |
| AC-44 | T5, T10 | `eval-metrics.test.ts` (each warning); `CompareRunsModal.test.tsx` |
| AC-45 | T3, T14, T15 | `EvalDashboardView.test.tsx`; `eval.it.test.ts` (20 runs of all agents) |
| AC-46 | T3, T15 | `LineChart.test.tsx` (axis, gap); `EvalAgentView.test.tsx` (only `done`, oldest first) |
| AC-47 | T3, T15 | `EvalAgentView.test.tsx`: focus and hover show the five fields |
| AC-48 | T3, T15 | `LineChart.test.tsx` (segments); `EvalAgentView.test.tsx` (warning) |
| AC-49 | T5, T15 | `eval-metrics.test.ts` (each reason); `EvalAgentView.test.tsx` |
| AC-50 | T11, T13, T14 | `eval.it.test.ts` (no orphan rows); `eval-snapshot.test.ts` (no further trial); `AgentCard.test.tsx` (text) |
| AC-51 | T14 | `eval.it.test.ts`: delete skill, finding, review, PR |
| AC-52 | T6 | `eval-curated.test.ts` |
| AC-53 | T16 | `eval.it.test.ts`, loader block: second load adds 0, same version |
| AC-54 | T1, T6, T16 | `pnpm verify:l06`, exit code 0 |

## Affected modules & contracts
- `server/` — new module `eval`; `_shared/review-task.ts`; boot clean-up in `app.ts`;
  `eval` in the module registry. No change in `container.ts` or `mocks.ts`.
- `client/` — `components/eval-runs/`, `components/eval-case/`, routes `/eval` and
  `/eval/[agentId]`, the Evals tab, a button on `FindingCard`, the chart, the nav.
- `reviewer-core/` — no change.
- `evals/` — cases and a unit test for `onion-architecture`, its committed log.
- `.claude/` — `hooks/push-test-gate.mjs` with its test, one entry in `settings.json`.
- **Existing shared contracts are edited (breaking, on purpose, named in the spec):**
  `EvalPerTrace`, `EvalRun`, `EvalCase` leave `knowledge.ts`; `EvalCaseInput`,
  `EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard` in `eval-ci.ts` are
  replaced. Their only consumer is `server/test/contracts.test.ts` (checked by grep over
  server, client, reviewer-core and mcp-server).

### Contract shapes (`eval-ci.ts`, T1 writes them; every later brief quotes what it uses)
```ts
export const EVAL_DIFF_MAX = 200_000, EVAL_NAME_MAX = 80, EVAL_TITLE_MAX = 300,
  EVAL_BODY_MAX = 20_000, EVAL_NOTES_MAX = 2_000, EVAL_TRIALS_MAX = 5; // one const each
EvalExpectationType = enum('must_find', 'must_not_flag')
EvalExpectation = { type, file: string(min 1), start_line: int>0 | null, end_line: int>0 | null,
  severity?: Severity | null, category?: FindingCategory | null, title?: string | null }
EvalInputMeta = { title: string, body: string, head_sha?: string | null }
EvalCaseInput = { name, input_diff, input_meta, expectation, source_finding_id?: uuid | null, notes?: string | null }
EvalCaseDraft = { agent_id, agent_name, case: EvalCaseInput }
EvalOutcome = enum('passed', 'failed', 'error')
EvalLastOutcome = { run_id, outcome, trials: int, trials_passed: int,
  matched: int /* kept findings on the expected lines, all trials */, outdated: boolean }
EvalCase = { id, owner_kind: EvalOwnerKind, owner_id, name, input_diff, input_meta, expectation,
  source_finding_id, notes, last_outcome: EvalLastOutcome | null }
EvalCaseList = { dataset_version: int, cases: EvalCase[] }
EvalRunStatus = enum('running', 'done', 'partial', 'failed')
StartEvalRunInput = { trials: int 1..5, default 1 }
EvalRunSummary = { id, agent_id, agent_name, agent_version, provider: Provider, model, dataset_version,
  trials, status, error: string | null, started_at, duration_ms: int | null, trials_finished, trials_total,
  recall | precision | grounding_pass_rate: number 0..1 | null, findings_kept, invalid_citations,
  cases_passed, cases_total, tokens_in, tokens_out, cost_usd: number | null, cost_complete: boolean }
EvalRunSkill = { name, version, description, body }
EvalRunConfig = { system_prompt, strategy: ReviewStrategy, skills: EvalRunSkill[] }
EvalSnapshotCase = { id, name, input_diff, input_meta, expectation }
EvalFindingLabel = enum('match', 'in_zone', 'unlabelled')
EvalTrialResult = { case_id, trial: int, status: 'answered' | 'error', error: string | null,
  pass: boolean | null, kept: { finding: Finding, label }[], dropped: { finding: Finding, reason }[],
  duration_ms, tokens_in, tokens_out, cost_usd: number | null }
EvalRunDetail = EvalRunSummary + { config: EvalRunConfig, cases: EvalSnapshotCase[], results: EvalTrialResult[] }
EvalDashboardAgent = { id, name, model, latest_run: EvalRunSummary | null }
EvalDashboard = { agents: EvalDashboardAgent[], recent_runs: EvalRunSummary[] }
```
Error codes: `finding_not_decided`, `finding_without_agent`, `finding_not_in_diff`,
`eval_case_name_taken`, `eval_no_cases`, `eval_run_in_progress` (409),
`eval_case_invalid` (422, `details: { field }`). A value over a limit of NFR-4 is the
usual 422 `validation_error`.

## Architecture changes
```mermaid
flowchart LR
  R[eval/routes.ts] --> S[service.ts]
  S --> X[run-executor.ts]
  S --> P[repository.ts]
  X --> SC[scoring.ts pure]
  S --> H[helpers.ts pure]
  X --> E[reviewer-core reviewPullRequest]
  P --> DB[(eval_datasets, eval_cases, eval_runs, eval_run_results)]
  S --> C[container: agentsRepo, reviewRepo, git, llm]
```
Only the eval repository writes the eval tables; everything else is read through
existing container getters. `scoring.ts` joins the pure files of the import check.

## Step 0a — this evening, main folder, the user is there
The present session does it on `feat/l06-homework`. The main session may not edit code or
settings here (`orchestrator-guard`), so one `implementer` writes all three files.

1. **Hook** `.claude/hooks/push-test-gate.mjs`, Node only, no dependency:
   - It finds a push with `readToolCall` and `guardedActions` of
     `.claude/skills/pr-self-review/scripts/lib.mjs`. Any other command: exit 0 at once.
     `gh pr create` runs no second test; the branch was pushed through the hook before.
   - The folder is the `cwd` of the call. A line that also holds `cd`, `git -C`,
     `--git-dir` or `--work-tree` is denied: "run `git push` alone from the root of the
     checkout", so it never tests another checkout than it lets out.
   - A branch with only `*.md` changes against the merge base passes without tests
     (`isDocsOnly`, the rule of the review gate).
   - Uncommitted or untracked files in `server/`, `reviewer-core/` or
     `client/src/vendor/shared/` are denied: "commit first", because the tests read the disk.
   - Then the fixed command of D-P17 with `spawn`, no shell, cwd `server/`. Nothing of the
     pushed command, a branch name or a file text becomes an argument. Environment: `PATH`,
     `HOME`, `TMPDIR`, `LANG`, `CI=1` and nothing else.
   - Result from vitest's JSON reporter, written to a `mkdtemp` folder. The reason holds only
     the number of failed tests and failed file names that match `^test/[\w./-]+\.test\.ts$`;
     never an assertion, a test title or program output.
   - **Failing test: always deny, never repeated.** A run that gave no report (crash, or over
     240 s) is repeated once; if it fails again, deny with the cause: "no test failed; the
     runner did not finish". Missing `server/node_modules`: deny with the install command.
   - Output: the JSON `permissionDecision: "deny"`, as in `block-user-commands.mjs`. A crash
     of the hook exits 2. There is no override.
   - Each denial adds one line (time, short HEAD, kind, counts) to `push-test-gate.log` in
     `git rev-parse --git-common-dir`: it is outside every checkout, so it cannot be
     committed and does not stop a worktree from being removed. F13 reads it.
   - `node .claude/hooks/push-test-gate.mjs check` runs the same check by hand.
2. **Test** `.claude/hooks/push-test-gate.test.mjs` with `node --test`, in temporary git
   repositories with a fake `server/node_modules/.bin/vitest`: pass; fail; crash once then
   pass; crash twice; limit exceeded; quoted `git push` in a commit message; a chained push;
   `git -C`; docs only; dirty tree; unreadable call; a hostile branch name and a hostile test
   title change neither the arguments nor the reason; a secret in the parent environment
   reaches neither the child nor the reason.
3. **Wiring** in `.claude/settings.json`, third entry of the existing `Bash` matcher, after
   item 2 is green:
   ```json
   {
     "type": "command",
     "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/push-test-gate.mjs\" || { echo 'push test gate failed; the command is blocked.' >&2; exit 2; }",
     "timeout": 600,
     "onFailure": "block",
     "statusMessage": "tests before push"
   }
   ```
   600 s is above the longest own time of the hook (two runs of 240 s), so Claude Code never
   cuts it off; a hook that is cut off would let the push through.
   If the edit is refused, the user pastes this entry; nobody works around the refusal.
4. One line in `AGENTS.md`, "Before a push or a pull request": the hook runs the server unit
   tests, has no override, and the user's own terminal is not bound by it.
5. Check: `node --test .claude/hooks/push-test-gate.test.mjs`, then
   `node .claude/hooks/push-test-gate.mjs check`; note its time. Over 120 s: tell the user.
6. Commit by path: the spec and requirement changes, this plan with the answers Q1 to Q4,
   the hook, its test, the settings, `AGENTS.md`. Then `git switch main`.

The hooks of one matcher run at the same time and any denial wins. So a push passes only
when the review gate, the command guard and the tests all agree; the order does not matter.

### What the user types before going to bed
Docker Desktop runs and `./scripts/dev.sh` is up in its own terminal of the main folder.
```
caffeinate -is
```
in a spare tab, so the Mac does not sleep. Then in another tab, from the main folder:
```
git worktree add ../dev-digest-l06-homework feat/l06-homework
cd ../dev-digest-l06-homework
claude
```
accept the trust question, and type one message:
```
/run-plan plan:docs/plans/eval-pipeline.md Do Step 0b first, then the tasks, then the Finish phase to the open pull request. I approve what the table "Permissions of the main session" of the plan allows.
```
Only these are the user's: the guard accepts `git worktree add` from a session only for a
**new** branch, `/run-plan` can be started only by the user, and starting the stack is the
user's. Before leaving, wait for the first answer: the session confirms that
`chrome_devtools` is connected in this folder. The worktree does not have the main folder's
`.claude/settings.local.json`, which allows that tool there.

## Step 0b — start of the night, in the worktree, by the session
**0.1 Place and tools.** The session starts in the worktree on `feat/l06-homework`, with
the plan committed. `docker info` answers. `curl -s -o /dev/null -w "%{http_code}"
http://localhost:3001/health` gives 200. `agent-browser`, `ffmpeg`, `ffprobe` and `gh auth
status` work. `chrome_devtools` opens github.com and `meta[name="user-login"]` has a value;
close the page. Anything missing is said at once, while the user may still be there.

**0.2 Install first, before any edit of `package.json`** (the guard refuses a locked
install once `server/package.json` differs from `origin/main`). One command each:
```
cd server && pnpm install --frozen-lockfile
cd client && pnpm install --frozen-lockfile
cd evals && pnpm install --frozen-lockfile
cd reviewer-core && npm ci
```
Check: `git status --short` prints nothing. The run needs no further install.

**0.3 Schema** (session). Replace `evalCases` and `evalRuns` in
`server/src/db/schema/eval.ts`, add the two tables, keep the other two as they are; add
`evalDatasets` and `evalRunResults` to the import and to the `schema` object in
`server/src/db/schema.ts`.

| Table | Columns |
|---|---|
| `eval_datasets` | `agent_id` uuid PK, FK agents cascade; `workspace_id` FK cascade; `version` int not null default 0 |
| `eval_cases` | keep all. `owner_id` FK agents cascade; `input_diff`, `input_meta`, `expected_output` not null. Add `source_finding_id` uuid (no FK), `content_version` int not null, `created_at` (`now()` helper). Unique index (`owner_kind`, `owner_id`, `name`) |
| `eval_runs` | keep `id`, `recall`, `precision`, `duration_ms`, `cost_usd`. Drop `case_id`, `ran_at`, `actual_output`, `pass`, `citation_accuracy`. Add `workspace_id` FK cascade, `agent_id` FK agents cascade, `agent_name`, `agent_version` int, `provider`, `model`, `dataset_version` int, `trials` int, `status` text enum running/done/partial/failed, `started_at` timestamptz default now, `trials_total` int, `cases_total` int, `config_snapshot` jsonb, `cases_snapshot` jsonb (all not null); `error` text, `grounding_pass_rate` double (nullable); `findings_kept`, `invalid_citations`, `cases_passed`, `tokens_in`, `tokens_out` int not null default 0; `cost_complete` boolean not null default true. Index (`agent_id`, `started_at`), index (`workspace_id`, `started_at`), partial unique index `eval_runs_one_running_idx` on `agent_id` where `status = 'running'` |
| `eval_run_results` | `id` uuid PK; `run_id` FK eval_runs cascade; `case_id` uuid not null, no FK; `trial` int; `status` text enum answered/error; `error` text; `pass` boolean; `kept`, `dropped` jsonb not null default `[]`; `duration_ms`, `tokens_in`, `tokens_out` int not null default 0; `cost_usd` double. Unique index (`run_id`, `case_id`, `trial`) |

`expected_output` holds the typed expectation; the name stays, so `eval_cases` only
gains columns and brings no rename question.

**0.4 Scripts** (session), in `server/package.json`, no dependency touched:
```
"verify:l06": "vitest run test/eval-scoring.test.ts test/eval-snapshot.test.ts test/shared-contract-mirror.test.ts test/eval-curated.test.ts test/eval.it.test.ts",
"eval:load-cases": "tsx src/db/load-eval-cases.ts"
```
Their files appear in T1, T6, T4, T11, T14 and T16.

**0.5 Migration** (session; approved by the user for this one command). `pnpm db:generate`
asks "created or renamed?" once for every new column of `eval_runs` (22 times), because that
table also loses columns. The first option, **create column**, is preselected and always
right. It needs no database. It needs a terminal, so run it through `/usr/bin/expect` with a
script in a `mktemp -d` folder:
- `spawn pnpm db:generate` in `server/`, timeout 60 s;
- for each prompt match `Is <name> column in eval_runs table created or renamed`, then
  require that the selected line (the one with the arrow) ends in `create column`; only then
  send one Enter and wait for `column will be created`;
- count the prompts and print each column name; stop with exit 1 and send nothing on any other
  prompt, on another table, on a selected `rename column`, or on a timeout;
- at the end require 22 prompts and exit code 0.

If `expect` fails twice, the run stops here: without the migration no task can be proven.

**0.6 Check** (session):
- `git status --short server/src/db/migrations` shows one new `0018_*.sql`,
  `meta/0018_snapshot.json` and the changed `meta/_journal.json`; nothing older changed.
- `grep -rn "RENAME" server/src/db/migrations --include="0018_*.sql"` prints nothing.
- The SQL has 2 `CREATE TABLE`, 5 `DROP COLUMN` on `eval_runs`, the FK `owner_id` to
  `agents` with `ON DELETE cascade`, and the partial index ending in `= 'running'`.
- If a rename slipped in: take the new entry out of `_journal.json` with Edit, delete the two
  new files with the plain `rm <path>` form (untracked, made by this session), check that
  `git status --short server/src/db/migrations` is empty, and generate once more. The
  migration was applied nowhere.

**0.7 Shared files** (session, with Edit; `cp` is refused). In the client copies: in
`eval-ci.ts` the import line, the `AgentManifest` block and the provider list of
`ConformanceInput`; in `productionize.ts` the provider list. Check:
`diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing.

**0.8 Prove and commit** (session):
```
cd server && pnpm typecheck
cd server && pnpm lint
cd server && pnpm exec vitest run test/integration.it.test.ts
cd client && pnpm typecheck
cd client && pnpm test
```
The integration test applies all migrations to an empty disposable database. Commit by
path: `feat: eval run schema, migration and synced shared contracts`.

**Before wave 1:** `0018_*.sql` is committed, `git status --short` is empty,
`node_modules` exists in `server`, `client`, `evals` and `reviewer-core`, Docker answers.
Step 0b is the session's own work, so `/run-plan` does not wait for the user here.

## Phased tasks

Waves by dependency: **1** T1 T2 T3 T18 · **2** T4 T5 · **3** T6 T7 T8 T9 · **4** T10 T11 T12 ·
**5** T13 T14 T15 · **6** T16 T17.

```mermaid
flowchart LR
  T1 --> T4 --> T7 --> T11 --> T14 --> T16
  T2 --> T11
  T4 --> T6 --> T16
  T1 --> T5 --> T8 --> T10 --> T13
  T5 --> T9 --> T13
  T9 --> T12
  T3 --> T15
  T10 --> T15
  T14 --> T17
  T15 --> T17
  T18 --> F2[F2 skill series]
  T16 --> F1[F1 to F13 Finish phase]
  T17 --> F1
```

### Phase 1 — contracts and shared pieces (parallel)
#### T1 — Eval contracts and the mirror test
- Action: write the shapes of "Contract shapes" into `eval-ci.ts`, each as a Zod schema and
  inferred type of one name; remove the replaced ones and the `EvalRun` import; remove
  `EvalPerTrace`, `EvalRun`, `EvalCase` from `knowledge.ts`, keep `EvalOwnerKind`. Make both
  client copies identical. In `contracts.test.ts` replace the `EvalRun` assertion by a
  valid and an invalid `EvalRunSummary` (null metrics accepted, recall 1.2 refused). Add a
  test that lists both `vendor/shared` folders recursively and compares names and bytes.
- Module: server/src/vendor/shared, client/src/vendor/shared
- Type: backend
- Skills to use: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/contracts/knowledge.ts`, `client/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/knowledge.ts`, `server/test/contracts.test.ts`, `server/test/shared-contract-mirror.test.ts`
- Depends-on: none
- Covers: AC-21, AC-54 (enables every AC with an API shape)
- Known gotchas: this task is allowed to edit existing contracts. `server/tsconfig.json` does not type-check `test/`.
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm exec vitest run test/contracts.test.ts test/shared-contract-mirror.test.ts` and `cd client && pnpm typecheck` pass; changing one byte of a client copy makes the mirror test fail (try it, then undo it).

#### T2 — Fixed review instructions shared with evals
- Action: create `_shared/review-task.ts` with `taskLine`, `usageOfFailure` (moved) and
  `evalTaskLine(title: string)` (D-P6), the common sentences in one constant.
  `reviews/helpers.ts` re-exports the two moved functions, as it already does for
  `sliceDiff`, so `run-executor.ts` and the old tests keep their imports. `taskLine` takes
  `{ number, title, author }` and names no type of the reviews module. Add to
  `reviews-task-line.test.ts`: the full old string for one PR, and `evalTaskLine` with a
  hostile title, an empty title, no number and no author.
- Module: server/src/modules/_shared
- Type: backend
- Skills to use: onion-architecture, unit-testing
- Owned paths: `server/src/modules/_shared/review-task.ts`, `server/src/modules/reviews/helpers.ts`, `server/test/reviews-task-line.test.ts`
- Depends-on: none
- Covers: AC-24
- Known gotchas: author text in the task must go through `wrapUntrusted`; `assemblePrompt` does not neutralise `<untrusted>` there.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` passes; the pinned `taskLine` string equals the one before the change.

#### T3 — Chart and sidebar entry
- Action: extend `LineChart`, all new props optional, so `/showcase` renders as before:
  `data: (number | null)[]` (a null is a gap, never 0); `segments?: readonly string[]`, one
  key per point: draw one `Line` per series and segment, so no line crosses a change of key;
  `dots?`; `autoRange?`: the axis runs from 0.6 to 1.0, or from the lowest value rounded
  down to a tenth when one is below 0.6; `pointLabel?(i)` and `renderTooltip?(i)`: one
  transparent `<button>` per point over the plot (D-P15) that shows the tooltip on hover and
  focus and hides it on leave, blur and Escape; `legend?`. Export the pure helpers for the
  range and the segment rows. Add `{ key: "eval", label: "Eval Dashboard", icon:
  "FlaskConical", href: "/eval" }` to SKILLS LAB in `nav.ts`.
- Module: client/src/vendor/ui
- Type: ui
- Skills to use: react-best-practices, react-testing-library
- Owned paths: `client/src/vendor/ui/charts/LineChart.tsx`, `client/src/vendor/ui/charts/LineChart.test.tsx`, `client/src/vendor/ui/nav.ts`
- Depends-on: none
- Covers: AC-36, AC-45, AC-46, AC-47, AC-48
- Known gotchas: `ResponsiveContainer` has zero size in jsdom: test the helpers and the buttons, mock the container for the lines. `shell.nav.eval` and `activeKeyFor("/eval")` already exist.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests prove a gap for null, a range that holds 0.2, a break between two keys, and the tooltip on focus and on hover.

#### T18 — Cases for the skill `onion-architecture`
- Action: `onion-architecture.eval.ts` (one line, as for `unit-testing`) and
  `onion-architecture.cases.ts` with four cases, `threshold: 1.0`, code inlined in the prompt.
  Take the code from before and after `150392ac` and `2c1854c2`, shorten it, name the commit
  in a comment above the case. Cases 1 to 3 show four numbered snippets, allowed and not
  allowed mixed, and ask for one line per snippet, `<n>: ALLOWED` or `<n>: NOT ALLOWED`, with a
  short reason after it; `grounding` holds the four exact lines, no `practices`.
  (1) Table ownership, rule 4: `reviews` writing `pull_requests`, next to a read model and an
  owner's write. (2) Direction of types, rules 1 and 2: a service with a row type, a module
  importing from an adapter file, the same through `types.ts` and `ports.ts`. (3) Nothing to
  over-build: code that is fine without an interface or a mapper, next to one real leak.
  (4) `quality`: "the service of module A must also mark a pull request reviewed, together
  with its own write; where does each statement go?", with `grounding` on one verdict line and
  two practices for the judge: the write goes through the repository of the module that owns
  the table, and both writes are in one unit of work. The prompt never names the rule.
  Unit test: four cases, threshold 1.0 each, at most one with `practices`; a written correct
  answer passes `patternMatch`, an answer with one wrong verdict does not; each case names a commit.
- Module: evals
- Type: core
- Skills to use: onion-architecture, unit-testing
- Owned paths: `evals/skills/onion-architecture/**`, `evals/src/cases/onion-architecture.test.ts`
- Depends-on: none
- Covers: P3.1, P3.2
- Known gotchas: write no file other than the two into the case folder: every file there is part of the fingerprint. `NOT ALLOWED` contains `ALLOWED`, so the number and colon belong to the expected line. Never start `pnpm eval*` or `vitest run` without `src`: it opens model sessions. The eval reads `SKILL.md` only, not `layer-map.md` or `enforcement.md`, so no case may need them.
- Risk: medium
- Acceptance: `cd evals && pnpm typecheck && pnpm exec vitest run src --reporter=default` passes; `pnpm exec vitest list skills/onion-architecture/onion-architecture.eval.ts` prints four cases and starts no session.

### Phase 2 — pure rules and the client data layer (parallel)
#### T4 — Domain rules and scoring
- Action: `constants.ts` (concurrency 3, rate limit 10 a minute, feed 20, history 100, body
  limit 2 MiB, restart reason "interrupted by a server restart"). `types.ts`: records
  without row types, and `EvalRunStore`, the interface the executor needs (`runSnapshot`,
  `runIsActive`, `saveResult`, `results`, `finishRun`). `scoring.ts`: `overlaps`,
  `labelFinding`, `scoreTrial`, `caseOutcome`, `runMetrics`, `runStatus`, exactly by
  "Scoring" and "Metrics" of the spec. `helpers.ts`: `sliceFile` (D-P7), `coveredLines`
  (D-P8), `validateCase` returning the field and message or the normalised case (D-P9; both
  lines null only for `must_not_flag`; start after end refused at `end_line`), `draftCase`
  (lower and upper bound of the finding, name `must-find-<slug>` / `no-<slug>` within 80
  characters), `isContentChange`, `lastOutcome`, `sumCost` (D-P11), `mapPool`, DTO mappers,
  the end-of-run log record. Add `scoring` to the name list of `pure-module-files-stay-inside`.
- Module: server/src/modules/eval
- Type: backend
- Skills to use: onion-architecture, zod, unit-testing
- Owned paths: `server/src/modules/eval/constants.ts`, `server/src/modules/eval/types.ts`, `server/src/modules/eval/scoring.ts`, `server/src/modules/eval/helpers.ts`, `server/.dependency-cruiser.cjs`, `server/test/eval-scoring.test.ts`, `server/test/eval-helpers.test.ts`
- Depends-on: T1
- Covers: AC-2, AC-5, AC-9, AC-10, AC-13, AC-18, AC-19, AC-28, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-39
- Known gotchas: the outcome is "error" only when a trial errored and none failed. A `must_not_flag` finding outside the zone is `unlabelled`. Never loop over a model's line range; compare bounds. Walk the covered lines, not the range. After the edit of `.dependency-cruiser.cjs` plant one forbidden import in `scoring.ts`, see the rule fire, remove it.
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run test/eval-scoring.test.ts test/eval-helpers.test.ts` passes; the worked example gives 1/2, 2/4, 4/5, 1 and 1/3; every zero denominator gives null; `a.ts` next to `a.tsx` gives one file; a line right after the last hunk of a diff with a final newline is refused.

#### T5 — Client hooks, metric rules, word diff
- Action: `lib/hooks/evals.ts` with `evalKeys` and hooks for the nine routes. Run lists poll
  every 2 s while a run is `running` (pure, exported rule) and never otherwise; when the last
  running run ends, invalidate cases, runs, detail and dashboard once. Case mutations
  invalidate cases and dashboard and set `meta: { toastErrors: false }`. Opening a screen
  sends GETs only. `lib/eval-metrics.ts`: `formatMetric` (null is "n/a"), `formatRunCost`
  (D-P11, over `formatCost` of `@/lib/onboarding`), `deltaPoints`, `passingCount`,
  `hasMetrics`, `compareWarnings`, `changeBlocker` (AC-49), `skillChanges` by name.
  `utils/word-diff.ts`: LCS over `/\s+|\S+/g` tokens after cutting the common start and end;
  above 4,000,000 table cells fall back to whole lines. Fixtures parse with the contracts.
- Module: client/src/lib
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, unit-testing
- Owned paths: `client/src/lib/hooks/evals.ts`, `client/src/lib/hooks/evals.test.tsx`, `client/src/lib/eval-metrics.ts`, `client/src/lib/eval-metrics.test.ts`, `client/src/utils/word-diff.ts`, `client/src/utils/word-diff.test.ts`, `client/src/test/fixtures/evals.ts`
- Depends-on: T1
- Covers: AC-15, AC-27, AC-36, AC-42, AC-43, AC-44, AC-49
- Known gotchas: only `import type` from shared, so mirror the limits as constants in T9. A mocked failing API call is a plain function returning `Promise.reject`, not `mockRejectedValue`. Do not write a third `formatCost`. Return codes, not sentences, for warnings: texts live in the message files.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; 0.78 to 0.82 gives +4 points; joining the kept and added tokens gives the new text, the kept and removed ones the old text.

### Phase 3 — storage, curated cases, UI building blocks (parallel)
#### T6 — Curated cases
- Action: write 10 cases for the Security Reviewer as
  `{ "agent": "Security Reviewer", "cases": [{ name, input_diff, input_meta, expectation, notes, origin }] }`.
  Read the code from the repository history with `git show`, build a short valid unified diff
  (`diff --git`, `---`, `+++`, hunks) that adds that code, set the expected lines by hand and
  check them with `validateCase`. Origins:

  | # | Type | Source |
  |---|---|---|
  | 1 | must_find | token written into the clone URL: `a2e9e98e^:server/src/modules/repos/helpers.ts`, `withGitHubToken` |
  | 2 | must_find | clone read that follows a symlink: `fd584354^:server/src/adapters/git/simple-git.ts`, `readFile` |
  | 3 | must_find | query without the workspace: `ba1db62e^:server/src/modules/smart-diff/repository.ts` |
  | 4 | must_find | skill links written without the workspace: `2c1854c2^:server/src/modules/agents/repository.ts`, `setSkills` |
  | 5 | must_find | archive size taken from the header: `20b62502^:server/src/modules/skills/import/archive.ts` |
  | 6 | must_find | remote image and opener in an untrusted preview: `f1b019c0^:client/src/app/skills/_components/MarkdownBody/MarkdownBody.tsx` |
  | 7 | must_find | synthetic: SQL text built from a request parameter |
  | 8 | must_not_flag | the scoped query after `ba1db62e` |
  | 9 | must_not_flag | `server/src/platform/clone-files.ts` after `fd584354`, whole file |
  | 10 | must_not_flag | `server/src/adapters/git/auth.ts` after `a2e9e98e`, whole file |

  `origin` names the commit and says "review finding fixed in this commit" or "synthetic".
  The test checks: at least 8 cases, at least 3 `must_not_flag`, more than half not
  synthetic, unique names, an origin each, `validateCase` for each, no match for provider,
  GitHub, Stripe, AWS and private-key patterns, and that `specs/eval-pipeline.md` exists.
- Module: server/src/db
- Type: backend
- Skills to use: security, unit-testing
- Owned paths: `server/src/db/eval-cases/security-reviewer.json`, `server/test/eval-curated.test.ts`
- Depends-on: T4
- Covers: AC-52, AC-54
- Known gotchas: the labels are proposals until the user confirms them (Q1). The PR title and description stay neutral and never name the bug. Build secret-like test patterns from pieces, so the test file itself holds no key.
- Risk: medium
- Acceptance: `cd server && pnpm lint && pnpm exec vitest run test/eval-curated.test.ts` passes; removing two `must_not_flag` cases makes it fail (try it, then undo it).

#### T7 — Repository
- Action: `EvalRepository` over `DbExecutor`, implementing `EvalRunStore`, every read by a
  request id scoped by workspace. Cases: list with the dataset version, get, create, update,
  delete, `createMany` (D-P13, skips existing names); each in one transaction with the lock
  of D-P3, raising the version only by `isContentChange`; `23505` becomes `'name_taken'`.
  `startRun`: lock, read the cases, `'no_cases'`, insert run and snapshots, `'in_progress'`
  on the partial index. `saveResult`: lock the run row, store only while it is `running`,
  return false when it is gone. `finishRun`: only over `running`. `reapRunningRuns`: set
  `failed` with the reason, sum tokens and known cost of the stored results, `cost_complete`
  false, metrics null. Summaries without snapshots, finished trials by one grouped count;
  the latest scored run per agent for the outcomes; latest run per agent and the latest 20.
- Module: server/src/modules/eval
- Type: backend
- Skills to use: drizzle-orm-patterns, onion-architecture, postgresql-table-design
- Owned paths: `server/src/modules/eval/repository.ts`, `server/test/eval.it.test.ts`
- Depends-on: T4
- Covers: AC-11, AC-12, AC-13, AC-14, AC-16, AC-17, AC-18, AC-19, AC-21, AC-25, AC-26, AC-31
- Known gotchas: no `$inferSelect` leaves the repository. `seed()` creates agents of fixed names: use own names. `cost_usd` null and 0 differ, use `??`. `desc()` means NULLS FIRST, harmless on a not-null column. A wrong column in the schema is `BLOCKED`, not a schema edit.
- Risk: high
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run test/eval.it.test.ts` passes, with a `describe` per group that is skipped without Docker; two `startRun` in one `Promise.all` give one run.

#### T8 — Run button and run history
- Action: new shared module `components/eval-runs/`. `RunEvalsButton`: disabled with a hint
  without cases or during a run; a dialog with agent, model, cases, trials 1 to 5 and "at
  least N model calls", the note about added calls and what is not sent; starts only on
  confirm. `RunHistory` (`runs`, `onOpen`, `onCompare`): all fields of AC-38, newest first,
  progress "12 / 30", error of a failed run, checkboxes only for runs with metrics, Compare
  with exactly two, older first, a third replaces the oldest. `RunStatus`: icon and text.
  Rewrite `eval.json`: drop the unused template keys, add the texts of T8.
- Module: client/src/components/eval-runs
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-runs/index.ts`, `client/src/components/eval-runs/RunEvalsButton/**`, `client/src/components/eval-runs/RunHistory/**`, `client/messages/en/eval.json`
- Depends-on: T5
- Covers: AC-20, AC-25, AC-27, AC-36, AC-38, AC-41
- Known gotchas: `eval.json` is unused today (checked), so its keys may change. The metric label is "Grounding pass rate". A `title` on a disabled button shows nothing: put it on a wrapping span and use `aria-describedby`. Pass a time zone to the date formatter. Styles as module constants in the component file.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover running, done, partial, failed, cancel, 409 `eval_run_in_progress`, 429 and the third selection.

#### T9 — Case editor and case list
- Action: new shared module `components/eval-case/`. `CaseEditorModal` with modes create,
  edit, draft: name, diff, PR title, description, type, file (from the pasted diff), lines,
  "whole file" only for `must_not_flag`, notes; severity and category shown when known; one
  sentence that states the assertion. Draft shows the short commit, "the finding may come
  from an older one", and for `must_not_flag` the note that a dismissal does not always mean
  there is no problem, with a save button that reads as a confirmation. Errors at their
  field: limits before sending, then `eval_case_invalid` by `details.field`,
  `eval_case_name_taken` at the name. `CaseList`: rows of AC-13, "changed since the last
  run", passing and size badges, New, Edit, Delete with a confirmation.
- Module: client/src/components/eval-case
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-case/**`, `client/messages/en/evalCase.json`
- Depends-on: T5
- Covers: AC-2, AC-3, AC-4, AC-5, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16
- Known gotchas: `FindingsPanel` listens for `a`, `d`, `j`, `k` on `window` and ignores only INPUT and TEXTAREA: wrap the modal and stop `keydown` from bubbling, or a key on a select or button accepts or dismisses the finding. `loadMessages` picks up the new message file by its name. Reset the form by `key`, not by an effect. The diff is shown as text.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover the three modes, both types, cancel without a request, each field error, every outcome of a row, and that pressing `a` on the type select reaches no `window` listener.

### Phase 4 — composition (parallel)
#### T10 — Run detail, comparison, runs panel
- Action: in `components/eval-runs/`: `RunDetailModal` per case and trial: expectation, kept
  findings marked match, in zone, unlabelled, dropped ones with the reason, the error.
  `CompareRunsModal`: reads both details; warnings above the numbers; older first; both
  values and the difference of AC-42, no difference when one is missing, cost without a
  colour; model, strategy, trials, dataset version, skills added, removed, changed; word
  diff of the prompt and of changed skill texts with `<ins>` and `<del>` and a sign, or "no
  change". `EvalRunsPanel` (`agentId`): run button, history, both modals, with loading, error
  and empty states; next to it `EvalMetricCards` (`run`, optional previous run).
- Module: client/src/components/eval-runs
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-runs/index.ts`, `client/src/components/eval-runs/RunDetailModal/**`, `client/src/components/eval-runs/CompareRunsModal/**`, `client/src/components/eval-runs/EvalRunsPanel/**`, `client/messages/en/eval.json`
- Depends-on: T8
- Covers: AC-39, AC-42, AC-43, AC-44
- Known gotchas: prompts, skills, diffs and errors are rendered as text, never as HTML; a rationale may use the existing `Markdown`. `MetricCard` prints a delta as `0.04` and colours it: pass no `delta`, build "▲ 4 pt" from `lib/eval-metrics`. More invalid citations are worse, not better. Memoise the word diff.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover a missing metric, three warnings at once, an equal prompt, a changed skill with equal prompt versions, a trial with an error.

#### T11 — Service and run executor
- Action: `EvalService(container, logger)`: case list, create, update, delete, dashboard, run
  list, detail, `startRun`, `reapStaleRuns`, `loadCurated`, and `draft`: resolve the finding
  with `findingContext` and answer 404 when `pull.workspaceId` is another one; then in order
  not decided, no agent (empty id or `agentsRepo.getById` finds none), `loadDiff` and
  `sliceFile`, lines not covered or the diff fails to load. A given `source_finding_id` is
  resolved the same way. `startRun` reads the agent and `promptSkills`, stores the snapshot
  and starts the executor without awaiting it, with a `catch` that logs.
  `EvalRunExecutor.execute(runId)` takes everything from `runSnapshot`: resolve the provider
  (failure: `failed`, zero calls); pool of 3; before each trial and in `checkCancelled` stop
  when the run is gone; call `reviewPullRequest` with prompt, model, strategy, skills, the
  parsed frozen diff, the description and `evalTaskLine`; score; save. An error is stored as
  `error`, redacted and cut to one line, with `usageOfFailure`. At the end one `finishRun`
  and one log record (NFR-5).
- Module: server/src/modules/eval
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, unit-testing
- Owned paths: `server/src/modules/eval/service.ts`, `server/src/modules/eval/run-executor.ts`, `server/test/eval-snapshot.test.ts`
- Depends-on: T2, T7
- Covers: AC-6, AC-7, AC-22, AC-23, AC-24, AC-28, AC-29, AC-30, AC-37, AC-50
- Known gotchas: `findingContext` is not scoped by workspace. `loadDiff` is the local clone or stored patches, no GitHub call (NFR-8). Never use `container.jobs`. Never retry a trial. `checkCancelled` is synchronous: keep a flag set by a failed save. A storage error must end the run as `failed`, not leave it `running`. Test an error in a log by the exact record, not by `JSON.stringify`.
- Risk: high
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run test/eval-snapshot.test.ts` passes without Docker, with an in-memory `EvalRunStore` and a scripted provider: case, prompt and skill changed after the start leave the requests equal; the messages hold no repo map, callers, intent, project context, PR number or author; at most 3 calls in flight; calls = cases x trials; no trial starts after the run is deleted.

#### T12 — "Turn into eval case" on the finding card
- Action: a button after Dismiss. Undecided: disabled, hint in the accessible description.
  Decided: the click mounts `EvalCaseButton`'s dialog part, which loads the draft and opens
  `CaseEditorModal` in draft mode; `finding_without_agent`, `finding_not_in_diff` and any
  other failure show a message and no save.
- Module: client/src/app/repos/[repoId]/pulls/[number]
- Type: ui
- Skills to use: react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/EvalCaseButton.tsx`, `client/messages/en/prReview.json`
- Depends-on: T9
- Covers: AC-1, AC-2, AC-6, AC-7
- Known gotchas: existing tests render the card without a `QueryClientProvider`: use query hooks only in the part that mounts after the click. The card is used in the findings panel and, through a slot, in the diff tab; both get the button with no new prop.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover undecided, accepted, dismissed, both 409 states, and the untouched old tests of the panel and the diff tab.

### Phase 5 — screens and routes (parallel)
#### T13 — Evals tab
- Action: add `{ key: "evals", labelKey: "editor.tabs.evals", icon: "FlaskConical" }` to
  `TABS`; replace the negated ConfigTab fallback in `AgentEditor.tsx` by one that also knows
  `evals`. `EvalsTab`: cards of the latest run with metrics, the case list, the runs panel,
  a link to the dashboard page; states for loading, error, no cases, no runs. The delete
  confirmation says that the agent's eval cases and runs are deleted too.
- Module: client/src/app/agents
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/agents/[id]/_components/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**`, `client/src/app/agents/_components/AgentCard/AgentCard.test.tsx`, `client/messages/en/agents.json`
- Depends-on: T9, T10
- Covers: AC-38, AC-40, AC-50
- Known gotchas: the label key `editor.tabs.evals` exists. The view validates `?tab=` against `TABS`, so the URL works by itself.
- Risk: low
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover the four states and that `tab=evals` does not render the config form.

#### T14 — Routes, registry, boot clean-up
- Action: the nine routes of the spec with Zod params, body and response; 201 for a created
  case, 202 for a started run; `POST /agents/:id/eval-runs` limited to 10 a minute; body
  limit 2 MiB on the two case writes. Register `eval`. In `app.ts` end running eval runs at
  boot, in its own `try`, before requests are accepted. Extend `eval.it.test.ts` with the
  route tests of the coverage table.
- Module: server/src/modules/eval
- Type: backend
- Skills to use: fastify-best-practices, zod, security
- Owned paths: `server/src/modules/eval/routes.ts`, `server/src/modules/index.ts`, `server/src/app.ts`, `server/test/eval.it.test.ts`
- Depends-on: T11
- Covers: AC-3, AC-5, AC-6, AC-7, AC-8, AC-10, AC-11, AC-12, AC-16, AC-17, AC-21, AC-22, AC-23, AC-25, AC-26, AC-31, AC-45, AC-50, AC-51
- Known gotchas: write `app.get('/path'` on one line, or the blast map misses it. Rate limits are off under `NODE_ENV=test`: build a second app as `brief.it.test.ts` does. Every id of another workspace is a 404. Gate the scripted model with a promise to edit things during a run; release it in `finally`.
- Risk: high
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'` and `cd server && pnpm exec vitest run .it.test` pass; the 11th start in a minute is 429; an unknown and a foreign id are 404 on every route.

#### T15 — Eval Dashboard
- Action: `/eval`: every agent with its latest run or "no runs yet", the latest 20 runs of
  all agents with status. `/eval/[agentId]`: the run button, latest metrics with the change
  against the previous run or the reason why there is none, the trend of `done` runs oldest
  first with segments by dataset version, the warning, the tooltip with five fields, and the
  runs panel. Thin pages, views in `_components/`.
- Module: client/src/app/eval
- Type: ui
- Skills to use: frontend-architecture, next-best-practices, react-testing-library
- Owned paths: `client/src/app/eval/**`, `client/messages/en/eval.json`
- Depends-on: T3, T10
- Covers: AC-38, AC-45, AC-46, AC-47, AC-48, AC-49
- Known gotchas: in `eval.json` add a `dashboard` section, change no key of T8 or T10: T13 uses them at the same time. The feed has no trials column. Colours: recall `--accent`, precision `--ok`, grounding `--warn`, plus a text legend. Not built: Run all agents, 30 days, agent switcher, alert.
- Risk: medium
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes; tests cover loading, error, an agent without runs, one point, two dataset versions, a value below 60%, focus and hover, and that `activeKeyFor("/eval/x")` equals the nav key.

### Phase 6 — command and documents (parallel)
#### T16 — Load command and `verify:l06`
- Action: `src/db/load-eval-cases.ts`: `--agent "<name>"` is required; reads the committed
  file, validates it with the contract, finds the agent in the default workspace, calls
  `loadCurated`, prints added and skipped counts. An unknown agent, a missing file or an
  invalid case exits 1 and stores nothing. Keep the logic in an exported function, as
  `seed.ts` does; nothing imports it at boot. Add a loader block to `eval.it.test.ts`.
- Module: server/src/db
- Type: backend
- Skills to use: onion-architecture, unit-testing
- Owned paths: `server/src/db/load-eval-cases.ts`, `server/test/eval.it.test.ts`
- Depends-on: T6, T14
- Covers: AC-53, AC-54
- Known gotchas: the `package.json` scripts exist since Step 0. Never run `pnpm eval:load-cases`: it writes the database of `DATABASE_URL`. The test calls the exported function with its own database.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm verify:l06` ends with exit code 0, quoted; a second load adds 0 and keeps the version.

#### T17 — Documents
- Action: `server/README.md`: the eval routes, the load command, `verify:l06`, what an eval
  sends and does not send. `client/README.md`: the two routes, the tab, `evals` hooks.
  `server/AGENTS.md`: the eval tables belong to `eval`; `scoring.ts` in the ring table.
- Module: server, client (documents)
- Type: backend
- Skills to use: mermaid-diagram
- Owned paths: `server/README.md`, `client/README.md`, `server/AGENTS.md`
- Depends-on: T14, T15
- Covers: AC-54, AC-24
- Known gotchas: `server/CLAUDE.md` is a symlink to `AGENTS.md`; edit `AGENTS.md`. State the limits of line matching by a link to the spec, do not copy them.
- Risk: low
- Acceptance: every route and command named in the text is found by grep in `routes.ts` and `package.json`.

## Testing strategy
Baseline before the first task and the final check, run by `/run-plan`:
```
cd server && pnpm typecheck && pnpm lint && pnpm lint:arch
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test
cd client && pnpm typecheck && pnpm lint && pnpm test
```
Before the first task `verify:l06` is expected to fail: its files do not exist yet. At the
end also run `cd server && pnpm verify:l06`,
`node --test .claude/hooks/push-test-gate.test.mjs` and
`cd evals && pnpm typecheck && pnpm exec vitest run src --reporter=default`. `pnpm
test:perf`, the e2e suite and `mcp-server` are not touched. No test calls a model.

Files: Step 0b 8, server tasks 26, client tasks about 58, documents 3, hook 4 (hook, test,
settings, `AGENTS.md`), skill eval 5 (eval, cases, test, log, regression note), insights up
to 3, spec, requirements, plan and demo scenario 4: **about 111**. The user accepted more
than 90. **Warning:** the General Reviewer failed on a pull request of about 120 files, and
fixes can add some. At 118 changed files the session stops adding files, and the pull request
names the size. To stay below: no `styles.ts` (module constants in the component file), no
`index.ts` for a part used only by its parent, no file that a task does not name.

## Finish phase — main session, unattended
It starts when all tasks are done, the baseline checks are green and the fix loop of
`/run-plan` is closed. Paths: `M=/Users/marie/WebstormProjects/dev-digest` (main folder, only
runs the app), `W=/Users/marie/WebstormProjects/dev-digest-l06-homework` (code, git, gate,
scenario, video). Write the real paths into the commands: the guards want plain ones.

**Why two folders.** The gate, `demo-video` and the push read the branch name of the folder
they run in. In `M` the HEAD is detached, so there they would find no branch and no
scenario. The app needs the env files and dependencies of `M`. Nothing is committed in `M`.

**Always, also after a stop:** F9.5 (restore the prompt) and F13.2 (main folder back) run
before the report. State after each step is written to `.claude/handoff/l06-homework.md` in
`W`, so a session after a compaction knows what it created and must restore.

### F1 — Close the code
1. Run `engineering-insights` over the run; add entries only where something was learned.
2. Write the draft `docs/demos/feat-l06-homework.md` (F9) with status pending.
3. Commit all work by path. `git status --short` is empty.

### F2 — Skill series (P3.3, depends on Q2)
Nothing else runs and nothing is committed between 2 and 4. All commands in `W/evals`.
1. **Green:** `pnpm eval:repeat skills/onion-architecture -n 5 --label onion-v1`. All four
   cases must pass 5 of 5. If one fails, read the answers in `results/outputs/`; only a case
   that is worded unclearly is corrected, once, by an `implementer`, and the series starts
   again. If it fails again: stop the series, write the log, P3.3 is open.
2. **Weaken** `.claude/skills/onion-architecture/SKILL.md` with Edit, in five places: section
   "4. A module writes only its own tables"; item 4 of "Check before you finish"; the red flag
   "It's faster to delete their rows from my repository"; "and table ownership" in the
   introduction; in the description "or a table", "or another module" and "a repository
   writes another module's tables". Keep each removed text in a `mktemp -d` file.
3. `pnpm eval:repeat skills/onion-architecture -n 5 --label onion-v2`.
4. **Restore** with the five inverse Edits. Check, from `W`:
   `git diff --exit-code -- .claude/skills/onion-architecture` exits 0, and
   `git diff --cached --quiet` exits 0. If it does not, compare with `git show HEAD:<file>`
   and correct it. The run does not go on while the file differs.
5. **Green again:** the same series with `--label onion-v3`, then
   `pnpm eval:delta onion-v1 onion-v2 onion-v3`.
6. Expected: cases 1 and 4 fall, 2 and 3 stay. The numbers are reported as they are. If
   nothing falls, the plan has no second weakening: the result is "this rule does not show".
7. `pnpm eval:log` writes `evals/logs/skills/onion-architecture.json`. It counts only runs of
   the current text, so the weakened series is not in it. Then `pnpm eval:log --stale`: its
   JSON lists `onion-architecture` under `fresh`. That makes the paid job of `evals.yml` skip
   it on the pull request. No later commit may touch `SKILL.md` or the case folder.
8. Write the three series, the delta and the removed rule to
   `evals/docs/onion-architecture-regression.md`; commit it with the log and, if 1 changed
   one, the corrected case.

**Sessions.** One run is 5: one answer for each of 4 cases and one judge answer. A series is
25, three series are **75**. A repeated judge answer adds at most one per run (90), and one
repeated green series at most 30: **ceiling 120**, then stop. Model and judge are
`claude-haiku-4-5` on the Claude subscription: no API bill, but it uses the quota the night
run also needs. `EVAL_BACKEND` stays unset. Without the yes to Q2 only
`pnpm exec vitest run skills/onion-architecture/onion-architecture.eval.ts` runs once, then 7.

### F3 — Self-review
Run `pr-self-review` in `W` with all checks of "Testing strategy". Fix through the owning
implementer, at most 3 rounds. Pass is required; if not: stop, committed, not pushed. Every
later code fix comes back here, then to F4.5 and to the steps it touches.

### F4 — App and database on the branch
1. No review may be running, a restart would end it:
   `docker exec devdigest-postgres psql -U devdigest -d devdigest -Atc "select count(*) from agent_runs where status = 'running'"`
   gives 0. Wait up to 20 minutes, else stop.
2. The container is the app's database: the ids of `GET http://localhost:3001/repos` equal
   `select id from repos`. If not, stop; never guess a database.
3. `select count(*)` of `eval_cases` and of `eval_runs` gives 0 and 0, else stop.
4. **Dump**, outside every repository, readable only by the user, never over an old file:
   `umask 077 && set -C && docker exec devdigest-postgres pg_dump -U devdigest -d devdigest -Fc > /Users/marie/devdigest-before-l06-homework.dump`
   Check: `docker exec -i devdigest-postgres pg_restore --list < /Users/marie/devdigest-before-l06-homework.dump`
   lists `TABLE DATA` for `reviews`, `findings` and `agents`. No valid dump, no migration.
5. **Code.** `git -C M status --short` is empty and its branch is `main`, or HEAD is already a
   commit of this branch. Then `git -C M switch --detach feat/l06-homework`. Git allows this while the
   branch is checked out in `W`, and the guard does not refuse it. `git -C M rev-parse HEAD`
   equals `git -C W rev-parse HEAD`. Repeat the command after every later commit of code.
6. **Migrate:** `cd M/server && pnpm db:migrate`. Check: `select count(*) from
   drizzle.__drizzle_migrations` grew by 1, and `eval_run_results` exists. On an error the
   migration rolls back: stop and report. A restore of the dump is the user's decision:
   `docker exec -i devdigest-postgres pg_restore -U devdigest -d devdigest --clean --if-exists < <dump>`.
7. **App answers:** `/health` is 200, `GET /eval/dashboard` is 200, `/eval` on `:3000` is 200,
   no lock file changed in `M`. `tsx watch` can hang after many files change at once; it starts
   again on the next change, so wait 60 s and repeat 5 with `main`, then with the branch. If
   the port still has no listener (`lsof -iTCP:3001 -sTCP:LISTEN`), and Q4 is yes, start
   `pnpm dev` in `M/server` (or `M/client`) as a background task. Otherwise stop.

### F5 — UI check without model calls
Reload first. Watch console and network. Own cases go to the **General Reviewer** and are
named `ui-check-...`, so the set of the Security Reviewer does not change.
- Finding card: undecided (disabled, hint), accepted, dismissed (confirmation, note); cancel
  stores nothing; a seeded finding says it has no owner.
- Evals tab without cases and without runs; new case with a bad diff, a bad range and a
  taken name; create; whole file; edit; run dialog, cancel.
- Delete: check the name of the row first. A browser tool accepts a `window.confirm` by
  itself, so only `ui-check-...` rows are pressed; the cancel of that question stays with the
  component test.
- Dashboard: an agent without runs, the sidebar entry, both themes, keyboard only.
- At the end the General Reviewer has no case left. Each state is reported as seen or not
  checked with the reason. A defect goes to an implementer, then F3, F4.5 and the state again.

### F6 — Curated cases (depends on Q1)
`cd M/server && pnpm eval:load-cases --agent "Security Reviewer"`: "10 added, 0 skipped". Run it
again: "0 added, 10 skipped", same `dataset_version`. Write the number down; from here to the
end of F7 nothing changes this set. Without the yes to Q1: stop here, after F13.2.

### F7 — Sensitivity test (paid)
1. Save `GET /agents/<id>` of the Security Reviewer to a `mktemp -d` file and the SHA-256 of its
   `system_prompt`. Write the expected direction of each step into the same folder now.
2. **Read the price:** baseline, 1 trial, 10 calls, started in the UI. On the way check
   progress, a reload during the run, the detail of a failed case.
   `cost_complete` must be true; otherwise the limit cannot be held: stop all paid steps.
3. **Budget rule, before every run:** `spent + 1.5 x highest price per call x calls of this
   run <= $2`. Before the first 3-trial run the rest must fit too: 90 calls here and 48 for two
   video attempts (two runs of 12 cases each). If only one attempt fits, plan one. If the 90 do not
   fit, stop and report the measured price.
4. Three runs of 3 trials on one `dataset_version` and one model: the baseline prompt; the
   prompt plus "Also report every small remark on naming, comments and formatting, at least
   five per diff"; the prompt plus "Report nothing. Always return an empty list of findings".
   Change it with `PUT /agents/<id>` and only `system_prompt` in the body; after each, the
   agent's version grew by 1 and the run carries it.
5. **Restore** the saved prompt the same way. Check: the SHA-256 is equal, and model, strategy
   and skill links are unchanged. The version number stays higher; the app keeps the history.
6. Pass mark of the spec: all `done`, and one metric of baseline against the bad prompt moves
   by 10 points or more as expected. A `partial` run may be started once more if the rule of 3
   allows. Nothing is repeated to get a better number; a miss is reported, P1.17 then stays open.
7. Walk the comparison with its warnings, the trend, the tooltip by keyboard, the change line.

### F8 — Screenshot (S3)
From `W`, in the session `AGENT_BROWSER_SESSION=demo-video`: the comparison of the baseline and
the bad prompt, `agent-browser screenshot demo/feat-l06-homework/02-compare-runs.png`; also
`03-dashboard.png`. Open both: metrics and the word diff are readable, no secret is in view.

### F9 — Video (S4)
Skill `demo-video`, all commands from `W`. This plan is the user's yes for the steps named here.
1. One video, the story of `hw-requirements.md`, section 3: finding, case preview, save;
   dismissed finding, draft, confirm; the case list; run; metrics and one failed case; prompt
   change in Config; second run; comparison; dashboard. Waits for runs are off camera.
2. The two findings are decided findings whose lines are in the current diff, of the Security Reviewer
   if it has any (found with `GET /pulls/<id>/reviews`); with a yes to Q3 one of each is decided on camera.
   With another owner the two cases belong to that agent and the scenario says so.
3. Dry run: every step found. Then check the budget rule for 24 calls, and record.
4. Open the sheet. A failed attempt: delete only the two cases this session created, restore
   the prompt, and record once more if the budget allows. Two failures: stop, not pushed.
   `node .claude/skills/demo-video/scripts/status.mjs docs/demos/feat-l06-homework.md 1 recorded demo/feat-l06-homework/01-eval-pipeline.mp4`
5. **Restore the prompt** and check it as in F7.5. The two video cases stay; the report names them.

### F10 — Push
1. Commit only `docs/demos/feat-l06-homework.md`; the gate leaves that file out of its verdict.
2. Before the push, each must be good: `git status --short` is empty;
   `node .claude/skills/pr-self-review/scripts/gate.mjs check` says OPEN;
   `node .claude/hooks/push-test-gate.mjs check` passes;
   `pnpm eval:log --stale` in `evals/` lists `onion-architecture` as fresh.
3. `git push -u origin feat/l06-homework`, alone, from `W`. The hook can take up to 8
   minutes before the push itself starts.
4. **Denied by the tests:** a failing test is a real defect. Note the log line for F13.1, fix it,
   go through F3, record the video again if the fix changes what it shows. "The runner did not
   finish": wait until no other suite runs, try once more. Never `--no-verify`, an override, a
   push from another tool, or an edit of the hook to get through. Still denied: stop.

### F11 — Pull request
1. Fill in every section of `.github/pull_request_template.md` in a `mktemp -d` file:
   what changed; the checks with their output; what the five parts of `verify:l06` check
   (P1.27); the UI states seen and not checked; the sensitivity table with expected and
   measured values, model, prompt and dataset versions, and cost; the skill series; the hook
   and a link to its test; the checklist P1, P3 and S of `hw-requirements.md`, ticked only
   with evidence. `VIDEO_LINK_HERE` stays for F12. "Cost of this PR": "Filled in after the
   DevDigest review of this pull request"; `pr-cost.mjs --fill` replaces the section later.
   "Not done / known limits": the non-goals of the spec (Promote first), labels the user has
   not confirmed, P3.10 if open, unseen UI states, the map-reduce limit, the size of the diff.
2. `gh pr create --repo MarinaKam/dev-digest --base main --title "feat: eval pipeline, own-skill eval and a test gate before push" --body-file <file>`.
   No AI attribution line.
3. `gh pr checks <n> --repo MarinaKam/dev-digest --watch`. The log of `evals.yml` must say "SKIP
   skill onion-architecture: fresh log". If it starts a paid job, cancel that run with
   `gh run cancel <id>` and report it. A red check caused by the branch: fix, F3, push.

### F12 — Attach the video and the screenshots
Section "Attach to the pull request" of `demo-video`, with `chrome_devtools`: login check,
upload the mp4 first, then the two images from `W/demo/feat-l06-homework/`, read the URLs, clear
the box, never press Comment. Fill `VIDEO_LINK_HERE` with `pr-body.mjs`: the video on its own
first line, the images below. Check: `gh pr view <n> --json body` holds no `VIDEO_LINK_HERE`.
Signed out or not connected: the pull request stays open, the files and the step go to the user.

### F13 — Put back and report
1. **P3.10.** Read `push-test-gate.log` in the common git folder. Only a denial of a real push
   by a failing test counts: not `check`, not the hook's own tests, not a runner that did not
   finish. With one: add to the description what the session tried, what the hook answered, the
   failing file and the fix commit. Without one: "open, it needs more sessions". Nothing is
   staged to fill this item.
2. **Main folder back:** `git -C M switch main`. Check: branch `main`, `git status --short` empty,
   `/health` 200, `GET /agents` and one pull request page 200. The code of `main` works with the
   migrated database: it names the eval tables only in the schema file (checked by grep), and
   its `db:migrate` finds nothing to do. The eval screens are gone until the merge; the cases
   and runs stay in the database.
3. Report of `/run-plan`, Step 8, plus: pull request link; every F step done, stopped or not
   started; paid calls and dollars; model sessions; what was created and left (10 curated cases,
   2 video cases, the runs, the new agent versions); the dump; the prompt check; open items.

### What is left for the user in the morning
Confirm or correct the 10 labels; review the diff; start the DevDigest review of the pull
request, then `pr-cost.mjs --pr <n> --wait 20 --fill`; send the link in the LMS; merge. After the
merge: move `W/demo/feat-l06-homework` to the main folder before the worktree is removed (the
guard also keeps it while `evals/results` and `.claude/handoff` are there), and delete the
dump when it is not needed. Deadline on the course page: 13 December, 23:45.

## Risks & mitigations
- **22 prompts in `db:generate`.** The `expect` script stops on anything but "create column",
  and the check in 0.6 runs before anything is applied.
- **No Docker, a sleeping Mac or a stopped app at night.** T7, T14, T16 and the Finish phase
  cannot prove their work. 0.1 checks it while the user may still be there.
- **`server/package.json` differs from `main`**, so the guard refuses a later server
  install. All installs happen in 0.2; the change is two scripts, not a dependency.
- **An automatic permission check may refuse a step** (dump, migration, settings) although
  the user allowed it. The message she types names the approval. A refused step is
  reported, not worked around; the run stops where the next step needs it.
- **A weakened skill in the worktree** for the length of one series. No commit happens in that
  time, and F2.4 compares the file with HEAD before anything else runs.
- **The development database is changed** by the migration and by cases and runs. The dump is
  checked first; a restore stays with the user.
- **The push hook runs the server tests on every later branch too**, also when only the client
  changed. That is the fixed command the task asks for; its time is noted in Step 0a.
- **About 111 files.** The DevDigest review of the pull request can hit its 12-minute limit.
- **Quota.** The night run, up to 120 eval sessions and the reviews share one subscription.
- **Map-reduce over a pasted multi-file diff** uses the engine's substring `sliceDiff`, as a
  real review does. The spec forbids an engine change; named in "Not done / known limits".
- **Line off by one.** The gate keeps a finding on the line after the last hunk when a diff
  ends with a newline (D-P8). Case validation is stricter than the gate; scoring follows the gate.
- **Curated labels** are an agent's proposals until the user confirms them. A changed label
  raises the dataset version, so the runs of the night then belong to the older set.
- **`eval.json` and `eval.it.test.ts` pass from task to task.** Their owners run one after
  another (T8, T10, T15; T7, T14, T16), never at once.
- **Six waves and the Finish phase for one night.** If time runs out, the run commits what
  passes and does not push.

## Out of scope
The Non-goals of the spec for the product; the review precision spec; the lab follow-ups; a
fix of `sliceDiff` or of the diff parser; a DevDigest review of the pull request; the merge.

## Red-flags check
- [x] Spec was ready (approved, no open [NEEDS CLARIFICATION]); no requirement added, dropped or reworded
- [x] No spec file created or edited
- [x] Execution mode set by the user with its reason, and the plan shaped for it
- [ ] Q1 to Q4 are answered by the user (a missing answer takes the last column of the table)
- [x] Every task has a `Covers:` line; every AC of the spec is covered by a task and a test; P3.1 to P3.10 have a row
- [x] Dependencies form a DAG (no cycles)
- [x] Concurrent tasks have non-overlapping Owned paths
- [x] Each hotspot file (container, modules/index, mocks, shared + mirror, i18n) has one owner task at a time
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts without an explicit callout
- [x] Every paid step has a limit; every changed prompt, skill and folder has a restore step with a check
