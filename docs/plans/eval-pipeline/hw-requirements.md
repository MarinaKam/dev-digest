# L06 homework: Eval Pipeline — full requirements checklist

Single source of truth for every session and subagent working on this homework.
Built on 2026-12-12 from: the LMS homework text, the seven screenshots on the
homework page, the L06 theory and lab videos (9 videos; **there is no example
video for this homework**), the local design sources (`screen_skills.jsx`,
`screen_agents.jsx`, `screen_cizruns.jsx`, `findings.jsx`, `components2.jsx`,
`data.jsx`, `data2.jsx`), and a read-only inventory of this repo at `6ef6635c`.

Re-checked on 2026-12-12 by an independent agent against the task text, the transcripts,
the design sources and the cited code; its corrections are applied.

Status: the decisions are in section 8; the spec is `specs/eval-pipeline.md`.

Deadline on the LMS page: 23:45, 13 December. The page shows no timezone.

## 1. What the feature is

A regression set for the **product** review agent. After a change of the system
prompt, the model or a linked skill, the user runs the same cases again and
compares recall, precision and grounding pass rate.

A case is a frozen diff plus an expectation tied to `file:line`: `must_find` (from
an accepted finding) or `must_not_flag` (from a dismissed finding). Cases live in
Postgres next to the source findings. A run stores a snapshot of the cases and of
the agent configuration. Scoring is plain code: same file and overlapping line
range. No model judges the result.

This is a different plane from the L06 lab. The lab package `evals/` tests the
development harness (skills, agents, workflow). The two must not share metrics or
cases (Key Concepts page).

## 2. Acceptance criteria

### P1 — required

User scenarios:
- [ ] P1.1 Turn an accepted or a dismissed finding into an eval case.
- [ ] P1.2 View and edit the saved expectation.
- [ ] P1.3 Run an agent on a frozen set.
- [ ] P1.4 See the metrics and the **number of invalid citations**.
- [ ] P1.5 Open the run history and compare two configurations.
- [ ] P1.6 See model, prompt version, dataset version and cost of **every** run.

Implementation points of the task (its heading is "Possible implementation"):
- [ ] P1.7 Tables `eval_cases`, `eval_runs` and, if needed, `eval_run_results`; the
      schema and the Zod contracts start from the template.
- [ ] P1.8 `Turn into eval case` on FindingCard. Accepted creates `must_find`;
      dismissed creates a **draft** `must_not_flag` that the user confirms.
- [ ] P1.9 `POST /agents/:id/eval-runs`. The run records a snapshot of the cases and
      the configuration version.
- [ ] P1.10 Scoring in code by `same file + overlapping line range`; its limitations
      are written in the spec.
- [ ] P1.11 Tab Evals in AgentEditor: case list, history and comparison of two runs.
- [ ] P1.12 Eval Dashboard in the left sidebar with the latest runs and statuses.
- [ ] P1.13 Sensitivity test: baseline → changed prompt → deliberately bad prompt. The
      metrics react predictably.

Acceptance criteria of the task:
- [ ] P1.14 At least 8 curated cases (a minimum for the exercise, not a production set).
- [ ] P1.15 `must_find` and `must_not_flag` both work.
- [ ] P1.16 A case made from a finding can be reviewed **before** it is saved.
- [ ] P1.17 A system prompt change visibly changes at least one metric in the
      sensitivity test.
- [ ] P1.18 The mechanical scoring makes no LLM calls.
- [ ] P1.19 A run stores dataset version, agent config and model.
- [ ] P1.20 `pnpm verify:l06` is green.

`verify:l06`:
- [ ] P1.21 Script in `server/package.json`, run as `cd server && pnpm verify:l06`, of the
      form `vitest run <paths>`. No test calls a model.
- [ ] P1.22 Scoring tests: `must_find` counts when the file is the same and the lines
      overlap; `must_not_flag` lowers precision; scoring makes no LLM call.
- [ ] P1.23 Snapshot test: editing a case after the start does not affect that run.
- [ ] P1.24 The Zod contract copies in `server` and `client` are identical.
- [ ] P1.25 (optional in the task) Integration test: the migrations apply and the eval
      routes answer; without Docker it is skipped.
- [ ] P1.26 (optional in the task) Extra checks: typecheck, presence of
      `specs/eval-pipeline.md`, `pnpm eval:quality`.
- [ ] P1.27 The PR describes in short what `verify:l06` checks.
- [ ] P1.28 If an explanation-quality score is ever added, it is a separate metric and
      never part of the mechanical recall. (A rule, nothing to build.)

### Process and submission

- [ ] S1 `specs/eval-pipeline.md` is created **first**, then the plan, and code starts
      only after approval.
- [ ] S2 `pnpm verify:l06` passes.
- [ ] S3 Screenshot of the comparison of two runs.
- [ ] S4 Short video: finding → case → run → metrics → prompt change → second run →
      comparison.
- [ ] S5 Link to the PR submitted in the LMS.
- [ ] S6 House rules: `pr-self-review` passes, UI check, recorded `demo-video`, the PR
      template filled in, "Cost of this PR", INSIGHTS entry if something was learned.

### P3 — additional tasks

Own-skill eval:
- [ ] P3.1 3–4 real cases in `evals/skills/<skill>/` for a skill **from L02**.
- [ ] P3.2 Mechanical checks, with an LLM judge only where a semantic check is needed.
- [ ] P3.3 Remove an important rule on purpose, show the regression on a **series** of
      trials, restore the green version.

Case Editor:
- [ ] P3.4 Create a case by hand: paste a diff, choose the expectation, the file and the
      line range.

Trends:
- [ ] P3.5 Chart of recall, precision and grounding pass rate per run.
- [ ] P3.6 Tooltip: model, prompt version, dataset version, cost, number of trials.
- [ ] P3.7 Points with different case sets are not compared without an explicit warning.

Hard gate before `git push`:
- [ ] P3.8 A **command** hook, not a prompt hook: it receives the command, runs a fixed
      test command and returns deny when the check fails.
- [ ] P3.9 It never runs arbitrary text from a PR and never prints secrets.
- [ ] P3.9a The two ready hook examples of the template are read first and the new hook
      follows them.
- [ ] P3.9b A prompt review before a push may stay as a separate optional check; it does
      not replace the mechanical test gate.
- [ ] P3.10 After several sessions, one **really** caught case is documented: what the agent
      tried to do and what stopped it.

### Lesson anti-patterns that constrain the design

- Positive cases only, with no `must_not_flag`.
- A suite made only of synthetic examples.
- Accept/dismiss taken as an error-free label without a manual check.
- Runs on different dataset versions shown as one time series.
- A valid `file:line` presented as proof that the finding is right.
- Recall, precision, cost and latency hidden in one opaque score.
- A conclusion from one lucky run; many trials of the treatment against a single
  control run.
- Reading only the score and never opening the failed case. The UI must therefore
  show expected and actual findings of a case.

## 3. Demo video script

One continuous story, as the checklist orders it:

1. Open a PR with a finished review; accept a finding; `Turn into eval case`; show the
   preview; save (`must_find`).
2. Dismiss another finding; the `must_not_flag` draft opens; confirm it.
3. Agent → Evals: the case list with at least 8 cases; `Run all evals`.
4. The run finishes: recall, precision, citation accuracy, invalid citations, cost,
   model, prompt version, dataset version. Open one failed case.
5. Config: change the system prompt; a new agent version appears.
6. Second run on the same dataset version.
7. Select the two runs → Compare: metric deltas and the prompt diff (also the screenshot
   for S3).
8. Eval Dashboard in the sidebar: latest runs, statuses, trend.

Steps 1, 2 and 5 change the development database (accept, dismiss, save, prompt edit).
Steps 3 and 6 also cost money. Each of them needs the user's yes.

## 4. Videos

No video shows a DevDigest eval screen. All nine videos were transcribed; frames were
read as contact sheets, one frame every 10 s.

| Video | Length | Content | Useful here |
|---|---|---|---|
| Theory 1 | 12:57 | Why evals, two planes, anatomy, pass@k / pass^k | 6:37: DevDigest gets its own eval UI "in the design"; 8:13: the input is a diff fragment plus expectations |
| Theory 2 | 7:58 | Skill Creator, roadmap | Positive and negative cases; read the traces of failed runs |
| Theory 3 | 13:28 | Where evals live, graders, judge | 0:48: product runs live in the database, so the user sees how an agent changes over time; 3:42: recall, precision, citation accuracy |
| Lab 1-6 | 48:09 | Skill Creator, `evals/` package, CI | Own-skill extra task only, see below |

Slides of theory 3 (read from frames):
- Cases in `eval_cases` through the button, runs in `eval_runs`. Every run records the
  version of the agent manifest; comparing two runs means comparing two manifests **on the
  same case set** (0:00-1:10).
- The manifest has two roles: the artifact deployed to CI and the axis of comparison in
  evals. The repo already has an `AgentManifest` schema
  (`server/src/vendor/shared/contracts/eval-ci.ts:152`).
- A change of the system prompt or the model of a DevDigest agent calls for a product eval
  run: recall, precision, citation accuracy (1:20-2:20).
- A finding matches when it names the same file and its line range overlaps the expected
  one. Dismissed cases work for precision. Citation accuracy is the share that survived the
  grounding gate (2:30-4:00).

Lecture notes, page "Key Concepts", product part:
- **Recall:** share of `must_find` cases for which the agent returned at least one matching
  finding.
- **Precision:** share of the returned findings that match a positive expectation and do not
  fall into a `must_not_flag` zone. The formula must be fixed in the spec, above all for
  findings **outside the labelled ranges**.
- **Grounding pass rate:** share of all findings with valid references to the allowed diff.
  More exact names are `citation_validity` or `grounding_pass_rate`.
- Limits of line matching to state in the spec: two different problems on one line count as
  a match; the same problem after a line shift can be missed.
- The button stores the diff **fragment**, the file, the line range and the expectation type.
- The user reviews the case: a dismissal does not always mean there is no problem, and an
  acceptance does not guarantee perfect wording.
- Real runs form the base of a regression set; synthetic cases cover rare conditions.
- Record next to quality: model and configuration version, tokens, latency, errors, cost.
  Do not fold them into one score.

For the own-skill extra task (lab 3, lab 4): scaffold with `pnpm eval:scaffold <skill>`;
series with `pnpm eval:repeat <path> -n 5 --label v1`, then `v2`, then
`pnpm eval:delta v1 v2`; never two series at once. In the video a threshold of 0.75 hid the
removed rule: the case still passed. Use threshold 1.0 or a `grounding` check so the case
really fails.

## 5. UI: screenshots vs design source vs task text

This table records what the sources show, not what is built. The scope is in
`specs/eval-pipeline.md`, "Non-goals": controls that the task text does not ask for are out.

| Element | Screenshot | Design source | Task text |
|---|---|---|---|
| FindingCard button | Flask icon, `Turn into eval case`, after Accept / Dismiss / Learn; enabled on a finding with no decision shown | Same, tooltip `Create a 'must find' eval case from this finding` or `Create a 'must NOT comment' eval case from this dismissal` | Only accepted or dismissed findings |
| Case modal from a finding | Not shown | Subtitle `Seeded from a accepted/dismissed finding`, banner `POSITIVE CASE` / `NEGATIVE CASE` with the assertion, name `must-find-<slug>` / `no-<slug>`, `Expected: no finding here`, badge `assert empty` | Preview before saving; a dismissed one is a draft to confirm |
| Case modal, normal | Name, tabs Diff / Files / PR meta, JSON expected output, badge `valid JSON`, `Finding skeleton`, last result line, `Run on save`, `Cancel`, `Run case`, `Save` | Same | Case Editor: diff, expectation, file, line range |
| Expectation of a negative case | `empty []`, name `clean-refactor-no-flags` | `must not flag` pill, `assert empty` | `must_not_flag`, tied to `file:line` |
| Case row | Status icon, name, `expected 1 finding, got 1` / `never run`, `CRITICAL · security`, run / edit / delete | Same plus a `must find` / `must not flag` pill | Case list |
| Evals tab | Four metric cards, `View full dashboard →`, case list. **No history, no comparison** | Same plus the line `Scoring is mechanical — a finding counts when file matches and line ranges overlap. No model call in the scorer.` | Case list, **history and comparison of two runs** |
| Dashboard overview | Agent cards with sparkline and three metrics, `Recent eval runs · all agents`, `Run all agents` | Same, `No eval runs yet` for an agent without runs | Latest runs and statuses |
| Dashboard of one agent | Back link, agent switcher, `30 days`, `Run eval`, alert on a precision drop, three cards with deltas, trend chart, runs table with checkboxes and `Compare` | Same; hint `Select two runs to compare`; a third selection replaces the oldest; the alert shows only when precision falls | Model, prompt version, dataset version and cost of every run (the mock has no dataset version column and shows the model only once) |
| Compare modal | `Compare runs · v6 → v7`; recall, precision, citation, cost with deltas; word diff of the system prompt; `Close`, `Promote v7` | Same; older run first | Compare two configurations; no promote |
| Trend chart | Legend, y axis 0.6–1.0, last point marked | Same, no tooltip | Tooltip with five fields, dataset warning |
| Metric name | `CITATION ACCURACY` / `CITE` | Same | `grounding pass rate`, `invalid citations` |
| Skill page, Evals tab | Shown under the extra task "own-skill eval" | Same | The text asks only for files in `evals/skills/<skill>/` |

Strings: overview subtitle `Regression harness across all reviewer agents · pick an agent to
see its runs`; agent page `Regression harness · N runs on the 20-trace gold set`; compare
subtitle `Old prompt vs new — metric deltas and prompt diff on the 20-trace gold set`; runs
table `Ran at, Version, Recall, Precision, Citation, Pass, Cost`; fourth card of the tab
`Traces passed 17/20`.

States the design does not show and that need design: run statuses (running, failed), loading,
an empty Evals tab. `client/messages/en/eval.json` already has `emptyCases`, `noRuns` and
`loadingCases`.

`3 / 5 passing`: the screenshot counts a never-run case in the total, the design source counts
only cases that ran and shows the number of cases in a second badge. The design source wins:
a case that never ran has not failed.

Colours: recall `--accent`, precision `--ok`, citation `--warn`.

Mock details that are not rules: the alert sentence ("a new false positive slipped in.
Recall and citation both up") is static text in the mock; here it is built in code from
the deltas. A rise in cost is green in the mock, which reads as an improvement.

## 6. Data the feature must hold

- **Case:** owner agent, name, type (`must_find` / `must_not_flag`), frozen diff, PR
  meta, expected file and line range, severity and category for display, source finding,
  notes.
- **Run:** agent, agent version, model and provider, resolved configuration (system
  prompt, strategy, skills with versions or text), dataset version, case snapshot,
  status, error, trials, metrics, cases passed and total, kept and dropped citation counts, tokens, cost,
  duration.
- **Result per case and trial:** expected, actual findings, dropped citations with the
  reason, pass, cost, duration.

## 7. Repo facts that shape the implementation

Already there:
- Tables `eval_cases` and `eval_runs` (`server/src/db/schema/eval.ts:7-35`, created in
  `0000_init.sql`). Contracts in `contracts/knowledge.ts:174-208` and
  `contracts/eval-ci.ts:20-90`. Strings in `client/messages/en/eval.json` (unused).
  `LineChart`, `MetricCard`, `Sparkline` in `client/src/vendor/ui/charts/`.
- `activeKeyFor("/eval")` in `client/src/components/app-shell/AppShell/helpers.ts:64` and
  `shell.nav.eval`. The sidebar itself (`client/src/vendor/ui/nav.ts:21-49`) has no entry.
- `reviewPullRequest` runs on a raw diff without a PR and returns `dropped` next to the
  kept findings, so the citation rate needs no engine change
  (`reviewer-core/src/grounding.ts`, `reviewer-core/src/review/run.ts`).
- `findingContext(findingId)` returns finding, review and pull
  (`server/src/modules/reviews/repository/review.repo.ts:101`).

Gaps and traps:
- **The template's `eval_runs` is one row per case.** It has `case_id` and no agent,
  version, model, status, dataset version or parent run, so history and comparison need a
  migration.
- `must_find` / `must_not_flag` exist in no table or contract; `expected_output` is
  `unknown`.
- **An agent version does not identify what ran.** Changing linked skills
  (`setSkills`, `server/src/modules/agents/repository.ts:372`) or a skill's text creates no
  agent version, and the version snapshot stores skill ids only. Switching a linked skill off
  or on changes the prompt as well, and attached context documents are never in a snapshot. The task names a skill
  change as a reason to re-run.
- Seeded agents have no `agent_versions` row for v1 (from the seed code).
- The `reviews` row holds neither its diff nor the commit. The diff as sent is only inside
  the run trace, as part of the prompt text (`run_traces.trace.prompt_assembly.user`);
  `loadDiff` (`server/src/modules/_shared/diff-loader.ts`) gives the **current** one, so a case
  made later can freeze a newer diff.
- A real review prompt also carries repo map, callers, intent and project context. None of
  it is in a case.
- The two seeded findings cannot become cases: the review has no agent and the PR files
  have no patch.
- Findings and reviews are deleted in cascade, so a case copies what it needs.
- The contract copies **already differ** in `eval-ci.ts` and `productionize.ts`;
  `knowledge.ts` is identical. `eval-ci.ts` must be synced for P1.24; `productionize.ts` matters
  only for a whole-folder test. The gate also compares changed shared files.
- The metrics in the template contracts `EvalRun`, `EvalTrendPoint` and
  `EvalDashboard.current` are not nullable; a metric without a denominator needs that.
- `eval_runs.case_id` deletes in cascade: deleting a case would erase its history.
  `eval_cases.owner_id` has no foreign key: deleting an agent leaves orphan cases.
- A run left `running` by a restart needs the same clean-up on boot as reviews, and the new
  route needs a tight rate limit like `POST /pulls/:id/review` (inference).
- `reviews.agent_id` can be empty or point to a deleted agent, so a finding can have no
  owner agent for a case. The button needs a state for it.
- The card has only Accept and Dismiss today. Learn and Reply to author from the mock are not
  part of this task.
- `LineChart` has `yMin = 0.6`, no tooltip, no dots and turns a missing value into 0. A
  bad prompt falls outside the axis.
- `container.jobs` retries and stops at 120 s: wrong for paid model calls
  (`server/INSIGHTS.md:73`). Reviews and Brief use an in-memory background run with polling.
- Body limit 1 MiB (`server/src/app.ts:50`) applies to a pasted diff; it can
  be raised per route (`skills/routes.ts:85`).
- The existing diff helper (`client/src/app/skills/_components/SkillVersions/helpers.ts:25`)
  compares lines and is private to the skills route; the design shows a word diff.
- Adding a tab also needs the ConfigTab fallback in `AgentEditor.tsx` changed.
- FindingCard is used in two places: the findings panel and the diff tab.
- The same model on different hosts gives different results (`reviewer-core/INSIGHTS.md`),
  so metrics move between runs without any change.
- The push gate (`check-gate.sh`) does not run tests itself: it trusts the recorded verdict.
  P3.8 is therefore not covered by it.
- In the course repository refs, the lab `settings.json` holds one `prompt` hook on
  `git push`; no second example was found. The task speaks of two.
- The course repository has a finished version of this feature on
  `upstream/full-functionality`. Only file names were listed; it was **not read**.
- The General Reviewer failed on a PR of about 120 files. Keep this PR smaller.
- A realistic secret in a case diff (`sk_live_…`) may be stopped by GitHub push protection.

## 8. Decisions

| # | Question | Recommendation | Decision |
|---|---|---|---|
| D1 | What goes in before the deadline? | This PR: all of P1 plus Case Editor and trends (both are on the same screens). Own-skill eval and push gate: two small PRs after it | Everything: P1 and all four extra tasks (user, 2026-12-12: "we will do everything"). The product feature with Case Editor and trends is one spec and one PR; the own-skill eval (P3.1-P3.3) and the push gate (P3.8-P3.10) go into the same branch and PR (user, later on 2026-12-12: "everything in one branch, the full homework, cut nothing"; this replaces the earlier choice of separate branches) |
| D2 | Spec file name: the task and its checklist say `specs/eval-pipeline.md`, the repo rule says a dated name | `specs/eval-pipeline.md` exactly, as a named exception | As recommended; confirmed with the spec, 2026-12-12 |
| D3 | The template's `eval_runs` is one row per case; the task needs one run over a set | New migration: `eval_runs` becomes the run, `eval_run_results` holds one row per case and trial | As recommended; confirmed with the spec, 2026-12-12 |
| D4 | Precision: what about findings outside the labelled ranges? | Matching findings / all returned findings (lecture notes), counted after the grounding gate (our choice: invalid citations already have their own metric). Unlabelled ones lower precision and are listed separately, so they can become cases. Empty denominator: no value, not 0 or 100% | As recommended; confirmed with the spec, 2026-12-12 |
| D5 | What is "dataset version"? Nothing like it exists | A number per agent that grows when the content of its case set changes; stored on the run. Comparing different versions shows a warning | As recommended; confirmed with the spec, 2026-12-12 |
| D6 | A skill change creates no agent version | The run stores the full configuration with the texts of the skills actually sent; compare shows prompt and skill changes. The version rules of agents stay as they are | As recommended; confirmed with the spec, 2026-12-12 |
| D7 | What does the agent see in an eval? | System prompt, linked skills, the frozen diff of the finding's file, PR title and description. No repo map, callers, intent or project context: they are not frozen. Written as a limitation | As recommended; confirmed with the spec, 2026-12-12 |
| D8 | History and comparison: the text puts them in the tab, the screenshots on the dashboard | Both places, with the same components | As recommended; confirmed with the spec, 2026-12-12 |
| D9 | The button on a finding that is neither accepted nor dismissed | Disabled with a hint. Nothing is stored before Save, for both types | As recommended; confirmed with the spec, 2026-12-12 |
| D10 | `Promote v7` in the compare modal: on the screenshot, not in the text; agents have no version restore | Leave it out and name it in "Not done / known limits" | Not built (user, 2026-12-12: what the task text does not ask for is not built) |
| D11 | Where do at least 8 curated cases come from? | Security Reviewer, 10 cases: most from real findings of the fork's PRs, a few synthetic, at least 3 `must_not_flag`. The user confirms every label | As recommended; confirmed with the spec, 2026-12-12 |
| D12 | Paid runs for the sensitivity test and the video | 3 configurations x 10 cases x 3 trials = at least 90 model calls (a broken answer is asked again, up to 2 times), plus the video. 3 trials is a cost choice; the lab advises 5 for skills. First one run to measure the real cost, then the rest within a limit of $2 | Approved by the user on 2026-12-12: up to $2 in total for the sensitivity test and the runs of the video |
| D13 | The course repository holds a finished version of this feature (`upstream/full-functionality`) | Do not read it; build from the task, the design and the lecture notes | The user, 2026-12-12: do not copy it; it may be consulted only for something the task does not describe |
| D14 | Evals tab on the Skill page: a screenshot under an extra task, not in its text | Do not build it | Not built (user, 2026-12-12: what the task text does not ask for is not built) |
| D15 | When does a case pass, and how do trials combine? | `must_find`: at least one match; extra findings do not fail it. `must_not_flag`: nothing overlaps the zone; the zone can be the whole file. Over several trials a case passes only if every trial passed; metrics are counted over all trials together. The UI button starts 1 trial by default | As recommended; confirmed with the spec, 2026-12-12 |
| D16 | Which diff does a case freeze? | The current one; when the finding's lines are no longer in it, the user sees that and no case is created | As recommended; confirmed with the spec, 2026-12-12 |
| D17 | Where do the curated cases live? Postgres is local, the mentor cannot see it | Also as a committed file, loaded by an explicit command. No private repository content, no string that looks like a live secret | As recommended; confirmed with the spec, 2026-12-12 |
| D18 | Mock controls without text behind them | Build `Run all agents` and `Run case` with the number of model calls named before the start, `Run on save` **off** by default, `30 days` as a filter. Leave out the `Files` tab and `Linked issue` | None of them is built: `Run all agents`, `Run case`, `Run on save`, `30 days`, the `Files` tab, `Linked issue` (user, 2026-12-12: what the task text does not ask for is not built). The number of model calls is named before a run starts |
| D19 | Prompt diff: words as in the design, or lines with the existing helper? | Words, as in the design | As recommended; confirmed with the spec, 2026-12-12 |
| D20 | Contract test: eval contracts only or the whole shared folder? | The whole folder; both drifted files are synced | As recommended; confirmed with the spec, 2026-12-12 |
| D21 | Own-skill eval: which skill from L02? `evals/skills/` holds only `unit-testing`, made in the L06 lab | `onion-architecture`, with threshold 1.0 and 5 trials per version | As recommended; confirmed with the spec, 2026-12-12 |
