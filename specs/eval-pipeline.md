# Spec: Eval Pipeline
Spec ID: SPEC-2026-12-12-eval-pipeline
Status: approved
Supersedes: none

File name: the undated path is a decided exception to the naming rule, because
the homework names `specs/eval-pipeline.md`.

Sources: the L06 homework digest
`docs/plans/eval-pipeline/hw-requirements.md` (criteria `P1.x`, `P3.4`–`P3.7`,
decisions `D1`–`D21`; the homework text and lecture definitions are quoted
there), the design screens, and the code at `6ef6635c` cited as `path:line`.

Scope rule (user, 2026-12-12): what a homework screenshot shows but the
homework text does not ask for is not built.

Amended 2026-12-19 after the mentor review of the homework: "Run case" moves from
the non-goals into the scope (AC-55 to AC-60), and the Evals tab names its run
button and its dashboard link as the design does (AC-40, AC-61).

## Problem and user

**Who.** A DevDigest user who maintains a reviewer agent and changes its system
prompt, its model or a linked skill.

**Today.** Nothing tells the user whether such a change made the agent better or
worse.
- Accept and dismiss on a finding are stored as timestamps and used for nothing
  else (`server/src/db/schema/reviews.ts:45-46`).
- The tables `eval_cases` and `eval_runs` exist, but no module reads or writes
  them. `eval_runs` holds one row per case and has no agent, version, model,
  status or dataset version (`server/src/db/schema/eval.ts:7-35`).
- An agent version does not identify what ran: linking a skill changes no
  version (`server/src/modules/agents/repository.ts:372`) and the version
  snapshot holds skill ids, not texts (`repository.ts:174-195`).
- The engine already reviews a raw diff without a pull request and returns the
  findings dropped by the grounding gate with their reasons
  (`reviewer-core/src/review/run.ts:144-160`, `grounding.ts:54`).

**Why now.** Course homework L06: a regression set for the product review agent.

## Goals / Non-goals

### Goals
- G1. Turn a decided finding, or a pasted diff, into a reviewed eval case.
- G2. Run an agent on a frozen set of cases and score it with plain code.
- G3. Show recall, precision, grounding pass rate, invalid citations, and for
  every run its model, prompt version, dataset version and cost.
- G4. Compare two runs: what changed in the configuration and in the metrics.
- G5. Make every comparison honest: different case sets and incomplete runs are
  named, never hidden.

### Non-goals
- Shown on a screenshot or in the mock, not asked for in the text, so not built:
  Promote in the compare window, the Evals tab on the Skill page and any
  skill-owned case, Run all agents, Run on save, the 30 days filter, the Files tab, Linked issue, the raw JSON editor with "Finding skeleton", the
  agent switcher and the precision alert on the dashboard.
- Own-skill evals in `evals/` (P3.1–P3.3) and the `git push` hook (P3.8–P3.10) are
  not part of this product feature. They ship in the same branch (user, 2026-12-12)
  and are specified by `docs/plans/eval-pipeline/hw-requirements.md`. The two planes
  share no cases and no metrics.
- No LLM judge. A later explanation-quality score would be a separate metric and
  never part of recall (P1.28).
- No single combined score.
- No cancel, no schedule and no automatic start of a run.
- No change of the agent version rules, the review flow or the grounding gate.
- No repository map, callers, intent or project context in an eval (D7).
- The implementation stays well below 120 changed files.

### Terms
| Term | Meaning |
|---|---|
| Case | A frozen diff, PR title and description, and one expectation |
| Expectation | `must_find` or `must_not_flag`, tied to a file and lines |
| Zone | The lines of a `must_not_flag` expectation, or its whole file |
| Trial | One review of one case inside a run |
| Run | One agent configuration over the whole case set, 1 to 5 trials per case |
| Kept / dropped finding | A finding that passed / failed the grounding gate |
| Test run | One review of one unsaved case, started from the case dialog. Not a run: it has no metrics and no place in the history |
| Prompt version | The agent's version number at the start of the run |
| Grounding pass rate | The metric the design labels "Citation accuracy" |

## User stories
- US-1: As a user, I want to turn an accepted or dismissed finding into an eval
  case and review it before it is saved, so that the label is mine.
- US-2: As a user, I want to see, create, edit and delete cases, so that the set
  also covers problems the agent never found.
- US-3: As a user, I want to run an agent on a frozen set, so that later edits
  cannot change a result.
- US-4: As a user, I want the metrics, the invalid citations and the details of
  a failed case, so that I know what went wrong and not only a number.
- US-5: As a user, I want the run history and a comparison of two runs, so that I
  can judge a configuration change.
- US-6: As a user, I want a trend per run that warns me when points are not
  comparable.
- US-7: As a user, I want one dashboard with the latest runs of all agents.
- US-8: As the developer, I want one free command that proves the pipeline works.

## Acceptance criteria (EARS)

### Case from a finding
- AC-1: WHILE a finding is neither accepted nor dismissed, the system shall show
  "Turn into eval case" on its card as disabled, with the hint to accept or
  dismiss it first.
  Observable: disabled button with the hint in its accessible description.
  Covers: US-1
- AC-2: WHEN the user presses the button on an accepted finding, the system shall
  open a `must_find` preview; on a dismissed one, a `must_not_flag` draft.
  Observable: the expectation type, the name (`must-find-<slug>` or
  `no-<slug>`), the file, the lines, and one sentence that states the assertion.
  Covers: US-1
- AC-3: The system shall store nothing until the user saves the preview.
  Observable: after opening and cancelling, the case list and the dataset version
  are unchanged. Covers: US-1
- AC-4: WHILE the preview comes from a dismissed finding, the system shall ask the
  user to confirm that the agent must stay silent there, and save only on that
  confirmation.
  Observable: the save button reads as a confirmation, next to a note that a
  dismissal does not always mean there is no problem. Covers: US-1
- AC-5: WHEN a preview is prepared, the system shall freeze only the part of the
  pull request's current diff that belongs to the finding's file, with the PR
  title, the description and the head commit the diff comes from.
  Observable: the diff holds one file; the preview shows the short commit and says
  that the finding may come from an older one. Covers: US-1
- AC-6: IF the finding's lines are not in the current diff, or no diff can be
  loaded, THEN the system shall say so and offer no save.
  Observable: error `finding_not_in_diff`; no case is created. Covers: US-1
- AC-7: IF the review of the finding has no agent, or its agent was deleted, THEN
  the system shall say that the case has no owner and offer no save.
  Observable: error `finding_without_agent`. Covers: US-1

### Case Editor and case list
- AC-8: WHEN the user starts "New eval case", the system shall let the user enter
  a name, paste a unified diff, enter a PR title and description, choose the
  expectation type, choose a file of that diff, and enter the line range.
  Observable: a saved case appears in the list. Covers: US-2
- AC-9: WHERE the type is `must_not_flag`, the system shall also offer the whole
  file as the zone.
  Observable: the saved expectation has no lines, and the list says "whole file".
  Covers: US-2
- AC-10: IF the diff cannot be parsed, the file is not in it, or the range touches
  no new-side line of a hunk of that file, THEN the system shall refuse to save
  and name the problem at the field.
  Observable: HTTP 422 `eval_case_invalid` with the field; nothing is stored.
  Covers: US-2
- AC-11: IF the agent already has a case with that name, THEN the system shall
  refuse to save.
  Observable: HTTP 409 `eval_case_name_taken`. Saving the same finding twice with
  the suggested name ends here. Covers: US-2
- AC-12: WHEN the user opens a saved case, the system shall show every field and
  let the user edit it.
  Observable: after a save, the list and a new opening show the new values.
  Covers: US-2
- AC-13: The system shall show for each case its name, its type, its location, the
  severity and category when known, and its outcome: passed, failed, error, or
  "never run". The outcome comes from the agent's latest `done` or `partial` run, or
  from the test run saved with the case, whichever started later (AC-58).
  Observable: rows such as "expected 1 finding, got 0"; icon plus text for the
  outcome. "Got" is the number of kept findings that overlap the expected lines;
  with several trials the row shows "passed 2 of 3 trials". Covers: US-2, US-4
- AC-14: IF a case was changed in a way that raises the dataset version after the
  run that gave its outcome started, THEN the system shall mark that outcome as
  outdated.
  Observable: "changed since the last run" on the row. Covers: US-2
- AC-15: The system shall count "N / M passing" only over cases that have an
  outcome, and show the size of the set separately.
  Observable: 3 passed, 2 failed, 1 never run gives "3 / 5 passing" and "6 cases".
  Covers: US-2
- AC-16: WHEN the user deletes a case, the system shall ask for confirmation, then
  remove it from the set and leave every past run unchanged.
  Observable: a run that used the case still shows its name, diff and result.
  Covers: US-2, US-3

### Dataset version
- AC-17: The system shall keep one dataset version per agent: 0 for an agent that
  never had a case, and one higher after every saved change of the set.
  Observable: `dataset_version` in the case list response. Covers: US-3
- AC-18: The system shall raise the dataset version when a case is added or
  deleted, or when its diff, PR title, PR description, expectation type, file or
  lines change.
  Observable: +1 per save. Covers: US-3
- AC-19: The system shall leave the dataset version unchanged when only the name,
  notes, severity, category or expected title of a case changes, or when a save
  changes nothing.
  Observable: same number before and after. Covers: US-3

A number is never reused: undoing an edit gives a new version, not the old one.

### Run
- AC-20: WHEN the user asks for a run, the system shall first show the agent, its
  model, the number of cases, the trials (1 to 5, default 1) and the smallest
  number of model calls (cases × trials), and start only after confirmation.
  Observable: a dialog with "at least N model calls"; cancelling it sends no
  request. The text says that a repeated answer or a per-file review strategy adds
  calls, and lists what an eval does not send (AC-24). Covers: US-3
- AC-21: WHEN a run starts, the system shall store the run and its snapshot as one
  unit: all cases, the dataset version, the trials, the agent name and version,
  provider, model, system prompt, review strategy, and the name, version,
  description and body of every skill sent, in order.
  Observable: `GET /eval/runs/:id` returns them all. Covers: US-3
- AC-22: The system shall execute and score a run only from its snapshot.
  Observable: a case, the prompt or a skill edited or deleted after the start
  changes neither the requests, nor the results, nor the stored snapshot.
  Covers: US-3
- AC-23: The system shall send the skills a review of that agent sends: linked and
  enabled, in link order.
  Observable: the snapshot equals that list at the start. Covers: US-3
- AC-24: The system shall send to the model only the system prompt, those skills,
  the frozen diff, the PR title and the PR description, plus the fixed review
  instructions, and shall pass every answer through the grounding gate.
  Observable: the captured request has no repository map, callers, intent or
  project context section. Covers: US-3
- AC-25: IF the agent has no cases, THEN the system shall start no run.
  Observable: the button is disabled with a hint; HTTP 409 `eval_no_cases`.
  Covers: US-3
- AC-26: IF a run of that agent is still running, THEN the system shall refuse a
  second one.
  Observable: two requests at the same time give one run and one HTTP 409
  `eval_run_in_progress`. Covers: US-3
- AC-27: WHILE a run is running, the system shall show its status and the number of
  finished trials without a page reload, also after a reload.
  Observable: "12 / 30" grows; the final state appears by itself. Covers: US-3

### Run status
- AC-28: WHEN every trial of a run has finished, the system shall set the status
  by this rule: all trials answered, `done`; some answered, `partial`; none,
  `failed`.
  Observable: `status` in the run and in every place that lists it. Covers: US-4
- AC-29: IF the model call of a trial fails, THEN the system shall store the trial
  as `error` with a redacted reason and go on with the next one.
  Observable: the run detail shows the reason; the other trials have results.
  Covers: US-4
- AC-30: IF the model provider is not configured, THEN the system shall end the run
  as `failed` with the reason and without a model call.
  Observable: zero calls on the provider. Covers: US-4
- AC-31: WHEN the server starts and finds a run still `running`, the system shall
  set it to `failed` with the reason "interrupted by a server restart", keep the
  results already stored, and give it no metrics.
  Observable: after a restart no run is stuck; its detail and known cost remain.
  It is not resumed. Covers: US-4

### Scoring
- AC-32: The system shall count a kept finding as a match when its file path equals
  the expected one exactly and the two line ranges share at least one line, both
  ends included.
  Observable: unit tests for inside, partial, one shared line, neighbouring lines
  (no match), other file (no match), reversed bounds. Covers: US-4
- AC-33: The system shall pass a `must_find` trial when at least one kept finding
  matches, whatever else was reported, and a `must_not_flag` trial when no kept
  finding overlaps the zone.
  Observable: unit tests for both types, whole-file zone included. Covers: US-4
- AC-34: The system shall pass a case in a run only when every trial of it
  answered and passed.
  Observable: 2 of 3 passed gives a failed case; an `error` trial without a failed
  one gives the outcome `error`. Covers: US-4
- AC-35: The system shall calculate recall, precision, grounding pass rate and
  invalid citations by the formulas in "Metrics", over all answered trials of the
  run together.
  Observable: unit tests for the worked example and every zero denominator.
  Covers: US-4
- AC-36: IF a denominator is zero, THEN the system shall give the metric no value.
  Observable: `null` in the API, "n/a" in the UI, a gap in the chart; never 0% or
  100%. Covers: US-4
- AC-37: The system shall score without a model call.
  Observable: in the run test the number of calls on the scripted provider equals
  cases × trials (single-pass, valid answers); scoring tests use no provider.
  Covers: US-4, US-8

### Run details, history and comparison
- AC-38: The system shall show for every run the start time, status, model, prompt
  version, dataset version, trials, recall, precision, grounding pass rate,
  invalid citations, cases passed of total, and cost.
  Observable: all of them in the Evals tab history and on the agent's dashboard
  page. The dashboard feed shows them too, trials excepted. Covers: US-4, US-5
- AC-39: WHEN the user opens a run, the system shall show per case and trial the
  expectation, the kept findings marked as match, in zone or unlabelled, the
  dropped findings with the reason, and the error if any.
  Observable: a failed case shows what was expected and what came. Covers: US-4
- AC-40: The system shall show in a new tab "Evals" of the agent editor the metrics
  of the latest run that has metrics, the case list, and the run history, newest
  first, with the comparison. "Run all evals" stands next to the case list and
  "View full dashboard" next to the metrics.
  Observable: the tab opens by URL; states for loading, error, no cases, no runs.
  Covers: US-5
- AC-41: The system shall enable Compare only when exactly two runs that have
  metrics (`done` or `partial`) are selected; a third selection replaces the
  oldest one.
  Observable: running and failed runs cannot be selected. Covers: US-5
- AC-42: WHEN two runs are compared, the system shall show, older run first, both
  values and the difference of recall, precision, grounding pass rate, invalid
  citations, cases passed and cost, and no difference where a value is missing.
  Observable: "78% → 82% ▲ 4 pt"; a cost difference carries no good or bad colour.
  Covers: US-5
- AC-43: WHEN two runs are compared, the system shall show the model, the strategy,
  the trials, the dataset version and the skills (added, removed, changed) of both,
  and a word-level difference of the system prompts and of changed skill texts.
  Observable: added and removed words differ in more than colour; an equal prompt
  reads "no change". Covers: US-5
- AC-44: IF the compared runs have different dataset versions, different trials, or
  one is `partial`, THEN the system shall name each of these above the numbers.
  Observable: a warning such as "Different case sets: dataset v3 and v4. The
  metrics are not directly comparable." Covers: US-5, US-6

### Dashboard and trend
- AC-45: The system shall offer "Eval Dashboard" in the left sidebar, with each
  agent and its latest run, and the latest 20 runs of all agents with status.
  Observable: the sidebar entry is active on its pages; an agent without runs says
  so; selecting an agent opens its page. Covers: US-7
- AC-46: The system shall plot recall, precision and grounding pass rate for each
  `done` run of an agent on its dashboard page, oldest first.
  Observable: three labelled lines; a missing value is a gap; the axis always
  contains every plotted value, also below 60%. Covers: US-6
- AC-47: WHEN the user points at or focuses a run in the chart, the system shall
  show its model, prompt version, dataset version, cost and number of trials.
  Observable: a tooltip with the five fields. Covers: US-6
- AC-48: WHILE the plotted runs have more than one dataset version, the system
  shall not join points of different versions with a line and shall show a
  warning that they are not comparable.
  Observable: a break in the lines at the change and a visible text. Covers: US-6
- AC-49: The system shall show a change against the previous run next to the latest
  metrics only when both runs are `done`, with the same dataset version and the
  same trials.
  Observable: otherwise no arrow, and a short reason. Covers: US-6

### Test run of one case
- AC-55: The system shall offer "Run case" in the case dialog next to Save, for a
  case from a finding, a new case and a saved one, and say before the press that it
  makes at least one model call and saves nothing.
  Observable: the button and the sentence in the dialog. Covers: US-1, US-2
- AC-56: WHEN the user presses "Run case", the system shall check the case by the
  rules of a save, then review it once with the agent's current prompt, model and
  skills, under the rules of AC-24 and AC-32 to AC-34, and store nothing.
  A taken name is refused only by the save: the result stays valid after a rename.
  Observable: an invalid case is refused at its field without a model call; the case
  list, the dataset version, the run history and the dashboard are unchanged.
  Covers: US-1, US-2
- AC-57: WHILE a test run is running, the system shall show that in the dialog and
  keep Save and Cancel usable. WHEN it ends, the system shall show passed, failed or
  error, the kept findings with their label and the dropped ones with the reason.
  Observable: the states in the dialog, without a page reload. Covers: US-4
- AC-58: WHEN the user saves a case whose test run has ended and whose content
  (AC-18) is still the one that ran, the system shall store that result with the case
  as its outcome.
  Observable: the case appears in the list at once with the outcome and the mark
  "test run"; it counts in "N / M passing"; a later run of the agent replaces it; a
  later content change marks it as outdated (AC-14). Covers: US-2, US-4
- AC-59: IF the content changed after the test run, the test run has not ended, or
  its result is no longer known, THEN the system shall save the case without that
  result.
  Observable: the dialog says so before the save; the case reads "never run".
  Covers: US-2
- AC-60: The system shall take the result of a test run only from its own memory,
  never from the request.
  Observable: the save sends an id; an unknown id, or one of another agent or
  workspace, changes no outcome. Covers: US-2
- AC-61: The system shall start "Run all evals" under the rules of AC-20, AC-25 and
  AC-26, from the Evals tab and from the agent's dashboard page.
  Observable: one button on each page. Covers: US-3

### Deletion and curated set
- AC-50: WHEN the user deletes an agent, the system shall delete its cases, its runs
  and their results with it, and the confirmation shall say so.
  Observable: no orphan rows; no further trial of its running run starts.
  Covers: US-2
- AC-51: WHEN a skill, a finding, a review or a pull request is deleted, the system
  shall keep every case and run unchanged.
  Observable: the case still opens with its diff; the run still shows the skill
  text. Covers: US-3
- AC-52: The system shall hold a committed file of at least 8 curated cases for the
  Security Reviewer, at least 3 of them `must_not_flag`, most taken from real
  findings, each with a note of its origin.
  Observable: an automated check of the counts, of the rules of AC-10, and of no
  string that looks like a live secret. Covers: US-8
- AC-53: WHEN the user runs the load command, the system shall add the curated cases
  to the named agent, skip names that exist, and report both counts.
  Observable: a second run adds nothing and leaves the dataset version unchanged.
  The command never runs on its own. Covers: US-2

### Verification command
- AC-54: The system shall provide `pnpm verify:l06` in `server/`, of the form
  `vitest run <paths>`, with the contents listed in "Verification".
  Observable: exit code 0, without a model key and without a model call; without
  Docker the integration part is reported as skipped. Covers: US-8

## Metrics

All counts cover the answered trials of one run. Trials that ended in `error`
are in no count; they make the run `partial`.

| Metric | Formula | Zero denominator |
|---|---|---|
| Recall | `must_find` trials with at least one match / `must_find` trials | no value |
| Precision | kept findings that match the `must_find` expectation of their case / all kept findings | no value |
| Grounding pass rate | kept findings / (kept + dropped findings) | no value |
| Invalid citations | number of dropped findings | 0 is a real value |
| Cases passed | cases that pass by AC-34 / all cases of the snapshot | cannot occur |

Consequences, stated on purpose:
- **Unlabelled findings** (kept, outside the expected lines) lower precision, in
  both case types. They may be real problems nobody labelled yet, so the run
  detail lists them separately.
- **`must_not_flag`** cases have no positive expectation, so every kept finding
  there lowers precision. A silent answer adds nothing to precision; it shows in
  "cases passed".
- **Duplicates.** Two kept findings on the expected lines count twice in both
  parts of precision and once in recall. Nothing is merged, so repetition can
  raise precision.
- **Dropped findings** never match, never break a zone and never enter precision.
- **Several trials** are pooled, not averaged per trial.

Example, 1 trial: case A (`must_find`) returns a match, a duplicate match and one
unlabelled finding; case B (`must_find`) returns nothing kept and one dropped
finding; case C (`must_not_flag`) returns one finding in the zone. Recall 1/2 =
50%, precision 2/4 = 50%, grounding pass rate 4/5 = 80%, invalid citations 1,
cases passed 1/3.

### Limits of line matching
- It does not read the meaning: two different problems on one line are a match.
- The same problem reported on shifted lines is a miss, even one line away.
- A finding with a very wide range matches easily.
- A wrong severity, category or title does not fail a case.
- Only new-side lines exist: a case about purely removed lines cannot be made.
- A renamed or differently written path does not match.
- A valid `file:line` proves only that the place exists, not that the finding is
  right. That is why the metric is called grounding pass rate.

### What is frozen in a run
| Frozen | Not frozen |
|---|---|
| Cases, dataset version, trials | The model behind its name, and the host the provider routes to |
| System prompt, strategy, provider, model name, prompt version | Provider defaults (temperature, reasoning) |
| Texts and versions of the skills sent | The fixed review instructions and the engine code of the installed DevDigest |

So two identical runs can differ: the same model on different hosts behaves
differently (`reviewer-core/INSIGHTS.md`, 2026-12-12). One run proves nothing;
compare runs with the same number of trials. What a run leaves out (repository
map, callers, intent, project context) can make an eval differ from a real
review of the same pull request.

## Edge cases
- EC-1: The finding has no decision — AC-1.
- EC-2: The decision is undone while the preview is open — accepted: the user
  still reviews and saves the label.
- EC-3: The pull request moved on since the review — AC-5, AC-6.
- EC-4: The lines still exist in the diff but hold other code now — accepted: code
  cannot detect it; the preview shows the diff and the commit for this reason.
- EC-5: No agent behind the review, as for the seeded findings — AC-7.
- EC-6: A seeded pull request without a diff — AC-6.
- EC-7: Pasted text that is no diff, or a file outside it — AC-10.
- EC-8: Double click on Save or Run — AC-11, AC-26.
- EC-9: Last case deleted — AC-25; the old runs stay.
- EC-10: A case is edited or deleted during a run — AC-22, AC-14.
- EC-11: The agent is deleted during a run — AC-50.
- EC-12: The prompt changes without a new run — accepted: the history shows the
  prompt version of each run.
- EC-13: Only a linked skill changed, so both runs have the same prompt version —
  AC-43 shows the skill difference.
- EC-14: A deliberately bad prompt returns nothing: recall 0%, precision without a
  value — AC-36.
- EC-15: A metric below the template chart's fixed 60% axis — AC-46.
- EC-16: Every model call fails — AC-28; no metrics.
- EC-17: The provider gives no price — the cost reads "unknown", never $0.00; with
  some prices known, the sum is marked as incomplete (NFR-5).
- EC-18: A seeded agent has no stored snapshot of version 1 — AC-21: the run keeps
  its own.

## Non-functional requirements
- NFR-1 (cost): `POST /agents/:id/eval-runs` accepts at most 10 requests a minute,
  as `POST /pulls/:id/review` does. `POST /agents/:id/eval-case-trials` has the
  same limit.
- NFR-2 (cost): a trial is never started again after it ended. The engine's own
  limits inside a trial stay as they are (2 repeated questions after an invalid
  answer, 12 minutes per call; `reviewer-core/src/review/run.ts:40-50`).
- NFR-3 (load): one run has at most 3 model calls in flight. At most 3 test runs
  are running at once; a further one is refused.
- NFR-4 (limits): diff up to 200,000 characters, name 80, PR title 300, PR
  description 20,000, notes 2,000. Above a limit: HTTP 422. The review prompt
  itself uses the first 4,000 characters of the description, as today.
- NFR-5 (observability): the end of a run writes one log record with run id, agent
  id, status, calls answered and failed, tokens in and out, duration, cost and
  whether the cost is complete. It holds no diff, prompt or finding text.
- NFR-6 (accessibility): every action works by keyboard, and no status, change or
  diff is carried by colour alone (WCAG 2.1 AA, 1.4.1 and 2.1.1).
- NFR-7 (isolation): every id in a request is resolved in the caller's workspace;
  an unknown or foreign id is a 404.
- NFR-8 (read cost): opening any eval screen makes no model call and no GitHub
  call.

## Cross-module interactions

Client, server (new eval area), agents, reviews, `reviewer-core` and the shared
contract take part. The eval area only reads agents, skills, findings and the
diff; it writes only the eval tables. The engine needs no change.

```mermaid
sequenceDiagram
  actor U as User
  participant W as Web app
  participant A as API
  participant D as Postgres
  participant E as reviewer-core
  participant M as Model
  U->>W: Run all evals, confirm N calls
  W->>A: POST /agents/:id/eval-runs
  A->>D: store run and snapshot (one unit)
  A-->>W: run id, status running
  loop each case and trial, from the snapshot
    A->>E: prompt, skills, frozen diff
    E->>M: structured review
    M-->>E: findings
    E-->>A: kept, dropped, usage
    A->>A: score by file and lines
    A->>D: store the trial result
  end
  A->>D: metrics and final status
  W->>A: read the run until it is final
```

```mermaid
stateDiagram-v2
  [*] --> running
  running --> done: every trial answered
  running --> partial: some trials answered
  running --> failed: no trial answered, no provider, or server restart
  done --> [*]
  partial --> [*]
  failed --> [*]
```

Failure contract: a trial failure stays in its trial (AC-29); a lost process ends
the run at the next start (AC-31). Runs execute in the API process, as reviews do,
so a single API instance is assumed. The shared job queue is not suitable: it
repeats failed work and stops it after 120 s (`server/INSIGHTS.md`, 2026-12-06).

## Provenance
| Input | Source | Produced by | Freshness | When missing |
|---|---|---|---|---|
| Finding, its decision | `findings` | Agent; the user | At preview | 404; AC-1 |
| Owner agent | The finding's review | Review run | At preview | AC-7 |
| Case diff (from a finding) | The diff a review would load now (`server/src/modules/_shared/diff-loader.ts`) | Git or stored patches | Current head at preview, then frozen | AC-6 |
| Case diff (by hand) | User text | User | Frozen at save | AC-10 |
| PR title, description | Stored pull request, or user text | PR author; user | Frozen at save | Sent empty |
| Curated cases | Committed file | Maintainer, labels confirmed by the user | At load | The command fails and stores nothing |
| Agent configuration, skills | Agents and skills tables | User | Start of the run | 404; a run without skills is valid |
| Model answer | Provider | Model | Per trial | AC-29 |
| Kept and dropped findings | Grounding gate | `reviewer-core` | Per trial | — |
| Tokens, cost | Provider answer | Provider | Per trial | EC-17 |
| Metrics, outcomes | Stored trial results | Code | End of the run | AC-36 |

## Contracts

Shapes only. Shared types live in `@devdigest/shared` (the server copy is the
source, the client copy is identical). The unused eval shapes of the template
(`EvalCase`, `EvalRun`, `EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`,
`EvalDashboard`) are replaced where they assume one row per case or metrics that
cannot be empty. `EvalOwnerKind` keeps `skill`, but this feature accepts only
`agent`.

**Expectation:** `{ type: must_find | must_not_flag, file, start_line, end_line,
severity?, category?, title? }`. Both lines are `null` only for a whole-file zone.
One case has exactly one expectation.

**Case:** `{ id, owner_kind, owner_id, name, input_diff, input_meta: { title, body,
head_sha? }, expectation, source_finding_id?, notes?, last_outcome? }`.

**Run summary:** `{ id, agent_id, agent_name, agent_version, provider, model,
dataset_version, trials, status: running | done | partial | failed, error?,
started_at, duration_ms?, trials_finished, trials_total, recall?, precision?,
grounding_pass_rate?, findings_kept, invalid_citations, cases_passed, cases_total,
tokens_in, tokens_out, cost_usd?, cost_complete }`.

**Run detail:** the summary plus `config { system_prompt, strategy, skills: [{ name,
version, description, body }] }`, `cases` (snapshot) and `results: [{ case, trial,
status: answered | error, error?, pass?, kept: [finding + label], dropped: [finding
+ reason], duration_ms, tokens_in, tokens_out, cost_usd? }]`.

| Route | Purpose | Errors |
|---|---|---|
| `GET /findings/:id/eval-case-draft` | Preview; stores nothing | 404; 409 `finding_not_decided`, `finding_without_agent`, `finding_not_in_diff` |
| `GET /agents/:id/eval-cases` | `{ dataset_version, cases }` | 404 |
| `POST /agents/:id/eval-cases` | Create; optional `trial_id` of a test run (AC-58) | 404; 409 `eval_case_name_taken`; 422 `eval_case_invalid` |
| `PUT /eval/cases/:id` | Edit; optional `trial_id` | as above |
| `DELETE /eval/cases/:id` | Delete | 404 |
| `POST /agents/:id/eval-runs` | Body `{ trials }`; starts a run, answers with its summary at once | 404; 409 `eval_no_cases`, `eval_run_in_progress`; 429 |
| `GET /agents/:id/eval-runs` | Summaries, newest first, at most 100 | 404 |
| `GET /eval/runs/:id` | Detail | 404 |
| `POST /agents/:id/eval-case-trials` | Body: a case; starts a test run, stores nothing | 404; 409 `eval_trial_busy`; 422 `eval_case_invalid`; 429 |
| `GET /eval/case-trials/:id` | State and result of a test run | 404 (unknown, or lost with a restart) |
| `GET /eval/dashboard` | `{ agents: [{ id, name, model, latest_run? }], recent_runs }` | — |

Stored data: `eval_cases` gains the typed expectation; `eval_runs` becomes one row
per run; new `eval_run_results` holds one row per case and trial. This is a new
migration. Existing migrations are untouched. No code has ever written the two
template tables, so no data is carried over. The user applies the migration.
A second migration adds one empty column to `eval_cases` for the saved test run. A
test run that is not saved lives only in the memory of the API process, as the state
of a running review does; a restart loses it.

## Untrusted inputs
| Input | Rule |
|---|---|
| Frozen or pasted diff, PR title and description | Data only. Reach the model through the same wrapping as in a review (`wrapUntrusted()`); length-capped (NFR-4); shown as text, never as HTML; never executed |
| File paths in a diff | Compared as strings only; never used to open a file |
| Model answer | Checked against the review contract, passed through `groundFindings()`, shown as text or through the existing safe Markdown view |
| Provider error text | Redacted before it is stored, shown or logged |
| Curated file | Validated by the same rules as user input; holds no private repository content and no string that looks like a live secret |
| System prompt, skill text in a comparison | Shown as text, never as HTML |

## Verification

### `pnpm verify:l06` (AC-54), no model call in any part
1. Scoring: `must_find` counts on the same file with overlapping lines;
   `must_not_flag` lowers precision; the formulas, the example and the zero
   denominators; no model call (AC-32 to AC-37).
2. Snapshot: a case, prompt or skill changed after the start does not affect the
   run (AC-22).
3. Contracts: every file of the shared contract folder is identical in `server`
   and `client`. Two files differ today (`eval-ci.ts`, `productionize.ts`) and are
   synchronised by this feature.
4. Presence of `specs/eval-pipeline.md`, and the check of the curated file
   (AC-52).
5. Integration, skipped without Docker: the migrations apply to an empty
   database, the eval routes answer, a restart ends a running run (AC-31).

The type check, the lint and the other suites stay separate commands.
`pnpm eval:quality` belongs to the harness plane and is not included. The pull
request describes these five parts in short (P1.27).

### Sensitivity test (P1.13, P1.17), started by the user
A paid procedure, never part of an automated check. Approved limit: $2 in total
for this test and the runs of the video (user, 2026-12-12). The main session
starts each run together with the user.

1. Load and confirm the curated set; write down the expected direction of each
   step before running it.
2. Run the baseline once with 1 trial and read its cost. Go on only if the rest
   fits the limit; otherwise ask the user.
3. Run with 3 trials each, on one dataset version and one model: the baseline
   prompt; a changed prompt that asks for extra low-value remarks (expected:
   precision falls); a deliberately bad prompt that tells the agent to report
   nothing (expected: recall falls, precision may have no value).
4. Pass: all three runs are `done`, and between the baseline and the bad prompt at
   least one metric moves in the expected direction by 10 points or more. The
   changed prompt's result is reported as it is, also when it surprises.
5. Restore the baseline prompt. The pull request shows the three runs.

### Who checks what
| Homework criterion | Covered by | Checked by |
|---|---|---|
| P1.1, P1.2, P1.8, P1.16 | AC-1 to AC-16 | Tests; UI check |
| P1.3, P1.9, P1.19 | AC-20 to AC-27 | Tests |
| P1.4, P1.10, P1.15, P1.18 | AC-32 to AC-39 | Tests |
| P1.5, P1.6, P1.11 | AC-38 to AC-44 | Tests; UI check |
| P1.7 | AC-21, AC-54 | Integration test |
| P1.12 | AC-45 | Tests; UI check |
| P1.13, P1.17 | Sensitivity test | User, paid runs |
| P1.14 | AC-52, AC-53 | Tests count the cases; the user confirms every label |
| P1.20 to P1.26 | AC-54 | The command |
| P1.27, screenshot, video, submission | — | User and the pull request |
| P1.28 | Non-goals | Review |
| P3.4 | AC-8 to AC-11 | Tests; UI check |
| P3.5 to P3.7 | AC-44, AC-46 to AC-49 | Tests; UI check |

## Open questions
none. The defaults this spec chose itself were confirmed with its approval on
2026-12-12: deleting an agent deletes its eval history (AC-50), case names are unique per
agent (AC-11), one run per agent at a time without a cancel (AC-26), the 10-point pass mark
of the sensitivity test, and the limits in NFR-3 and NFR-4.
