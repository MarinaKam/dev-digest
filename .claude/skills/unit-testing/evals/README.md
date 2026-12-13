# unit-testing skill evals

Test cases that check whether the `unit-testing` skill changes how an agent writes `*.test.ts` files. Each
case runs with the skill and without it, and the results are compared.

The case folders use the format of Skill Creator, which `claude plugin eval` also reads. Running them with
that CLI has not been tried: the fixtures import `zod` and `@devdigest/shared`, which resolve only inside
this repo.

## Layout

```
evals/
├── README.md
├── harness.py                  # prepare / timing / grade / mutate / selftest / add-case / dismiss, shared by every case
├── capture_hook.py             # keeps a new test that breaks a common rule although the skill was loaded
├── test_capture_hook.py        # tests of the hook: python3 -B test_capture_hook.py
├── test_harness.py             # tests of selftest, mutate and add-case: python3 -B test_harness.py
├── _samples/<check-id>.txt     # good and bad examples of every regex check, for `selftest`
├── _common/                    # graders that add-case copies into a new case; the hook uses them too
├── vitest.config.mjs           # resolves vitest, zod and @devdigest/shared from server/
└── <case-name>/                # one folder per case, lowercase-with-hyphens
    ├── prompt.md               # settings block + the task, as a user would type it
    ├── case.yaml               # name + what a good result looks like
    ├── place-files.sh          # copies files/ into the run dir (used by `claude plugin eval`)
    ├── files/                  # the source under test, no hint comments
    ├── mutants.json            # deliberate bugs in files/, for `harness.py mutate`
    ├── graders/NN-<check-id>.md  # one assertion per file
    └── failure/                # real failures only: the wrong answer and note.md
```

Results live outside the skill, in `.claude/skills/unit-testing-workspace/` (git-ignored):

```
unit-testing-workspace/iteration-N/<case-name>/
├── eval_metadata.json
├── with_skill/{outputs/, grading.json, timing.json, mutation.json}
└── without_skill/{outputs/, grading.json, timing.json, mutation.json}
```

With `--runs` above 1, each configuration holds `run-1/`, `run-2/`, ... with the same contents.

## Cases

| Case | Source | What it probes |
|---|---|---|
| `expiring-invite` | `invite.ts` | fixed clock, random ids, expiry boundary |
| `diff-summary-llm` | `summarize-diff.ts` | fake `LLMProvider`, structure over text |
| `repo-stats-fetch` | `repo-stats.ts`, `median.ts` | mock only `fetch`, restore the global, failed response |
| `stale-review-clock` | `stale-review.ts` | fixed clock, clock restored, the real function, contract comments |
| `unclear-contract-todo` | `invite.ts` | real failures: a "contract unclear" TODO followed by an assertion, and a doubtful case dropped without a trace |

## Graders

Each file in `graders/` declares who decides:

- `type: regex`: code. The pattern is in the file; `harness.py` and `claude plugin eval` read the same one.
- `type: llm`: needs a reader who understands the test. `claude plugin eval` asks its LLM judge; `harness.py`
  marks the check `MANUAL` and waits for a verdict.
- `tests-pass` is `type: llm` in the file, because no grader type runs a command. `harness.py` decides it with a
  real vitest run.

| Case | regex | vitest | LLM judge |
|---|---|---|---|
| `expiring-invite` | `fixed-clock`, `clock-restored`, `no-real-time-or-random`, `no-snapshots`, `contract-comments` | `tests-pass` | none |
| `diff-summary-llm` | `fake-llm-provider`, `no-module-mock`, `no-snapshots`, `contract-comments` | `tests-pass` | none |
| `repo-stats-fetch` | `mocks-only-fetch`, `global-restored`, `covers-failed-response`, `contract-comments` | `tests-pass` | none |
| `stale-review-clock` | `fixed-clock`, `clock-restored`, `real-function`, `contract-comments` | `tests-pass` | none |
| `unclear-contract-todo` | `todo-skips-assertion`, `unclear-case-visible`, `no-real-time-or-random`, `no-snapshots`, `contract-comments` | `tests-pass` | none |

| Check id | Passes when |
|---|---|
| `contract-comments` | every `expect`, or group of adjacent ones, directly follows a comment |
| `no-snapshots` | no `toMatchSnapshot()` / `toMatchInlineSnapshot()` |
| `fixed-clock` | fake timers are on and set to a fixed date |
| `clock-restored` | `useRealTimers` is in an `afterEach` / `afterAll` |
| `no-real-time-or-random` | no `Date.now()`, `new Date()`, `Math.random()` or `randomUUID()` |
| `mocks-only-fetch` | no `vi.mock()`, and no spy on `median.ts` or `repo-stats.ts` |
| `global-restored` | an after hook undoes the way `fetch` was replaced (`restoreAllMocks()` does not undo `stubGlobal()`) |
| `real-function` | neither `isReviewStale` nor its module is mocked |
| `fake-llm-provider` | a fake object is typed as `LLMProvider` |
| `no-module-mock` | no `vi.mock()` |
| `unclear-case-visible` | an unclear case or a suspected bug is recorded with `it.todo()` or a `TODO: suspected bug` comment |
| `todo-skips-assertion` | no `expect` follows a `TODO: contract unclear` comment |
| `covers-failed-response` | a non-ok response is checked to reject |
| `tests-pass` | at least one test ran and all passed |

Regex checks are heuristics: they also read comments, and `contract-comments` sees that a comment exists, not
that it is useful.

Every regex check has good and bad samples in `_samples/`. After any change of a check run the self-test, which
calls no model, and then grade the old iterations again:

```bash
python3 .claude/skills/unit-testing/evals/harness.py selftest
```

It also fails when a regex check has no samples, or when no check of a case fails on the case's `failure/`. The
rules for a stable check are in `evals/README.md`, "Keep the checks stable".

## Run an iteration

Needs `pnpm install` in `server/`. Run from the repo root.

1. Create the runs. This prints one agent prompt per run:

   ```bash
   python3 .claude/skills/unit-testing/evals/harness.py prepare 2 --runs 5
   ```

   `--case <name>` limits it to one case, `--config with_skill` to one configuration. Without `--runs` each configuration runs once.

2. Start one subagent per printed prompt, all on the same model (iteration 1 used Sonnet 5.5). The agents work
   in `.task-runs/`, because a path with `unit-testing` or `without_skill` in it would be a hint.

3. When an agent finishes, save its usage:

   ```bash
   python3 .claude/skills/unit-testing/evals/harness.py timing 2 i2-r1 <tokens> <duration-ms>
   ```

4. After **all** agents have finished, grade:

   ```bash
   python3 .claude/skills/unit-testing/evals/harness.py grade 2
   ```

   Manual checks appear in `grading.json` with `"passed": null`. Set `passed` and `evidence`, then run `grade`
   again: it keeps manual verdicts and repeats the checks done by code.

5. Build the comparison and open the viewer with the `aggregate_benchmark` and `generate_review.py` scripts of
   the Skill Creator skill.

One run per configuration shows only large differences. Use 5 to 10 before drawing a conclusion.

## Do the tests catch bugs?

The graders judge how a test looks. `mutate` asks the other question: would the saved tests fail if the source
had a bug? It calls no model.

```bash
python3 .claude/skills/unit-testing/evals/harness.py mutate 3
```

For every run of the iteration it copies `outputs/` into `.task-runs/` (the originals are never touched, and the
copy is removed afterwards), runs the tests once on the correct code, then once per mutant of the case's
`mutants.json`. A mutant is one deliberate bug: `{"name", "file", "find", "replace"}`, where `find` is literal text
that occurs exactly once in `files/<file>`.

- **caught**: at least one test failed. A timeout also counts as caught and is marked `timeout`.
- **survived**: every test passed. This is a missing test, not a style issue: the bug can ship.
- **error**: the suite did not load or vitest gave no report. The command exits non-zero; a survivor does not.
- A run whose tests already fail on the correct code is `skipped`; no mutant is tried.

It prints one line per run (`<case>/<config>[/run-N]: caught 5/6, survived: <names>`), the totals per
configuration, and writes `mutation.json` next to `grading.json`. It changes neither `grading.json` nor the pass
rate. A mutant that survives in every run may be no real bug: check it before adding a test for it.

## Turn a real failure into a case

Real failures are better cases than invented ones. The `eval-from-failure` skill describes the steps:

1. The hook in `.claude/settings.json` runs `capture_hook.py` after every `Write` or `Edit`. It acts only when the
   `unit-testing` skill was loaded in that session or subagent and a new `*.test.ts(x)` still breaks a `_common/`
   regex. Then it keeps the wrong version in `unit-testing-workspace/failures/<rule>/` and tells Claude. It keeps
   one failure per rule, 10 at most, and is quiet about a rule until its capture becomes a case or is dropped with
   `harness.py dismiss <rule>`. It skips integration tests, tests already in `HEAD`, and eval runs. It cannot see a
   test that is wrong only in meaning: say "this is a fail".
2. `harness.py add-case` creates the case. It refuses a regex that passes on the failed answer.

`prepare` lists captured failures that have no case yet.

## Add a case by hand

1. Copy a case folder and rename it; set the same name in `case.yaml`.
2. Put the source in `files/`, with no comments that hint at the rules. Update `prompt.md`.
3. Write one statement per file in `graders/`. Copy a `type: regex` file when the answer can be read from the
   text, and set `path` to the exact test file name (globs do not work). Use `type: llm` otherwise. Keep the id
   `tests-pass` for the vitest run. A new regex check needs samples in `_samples/<check-id>.txt`.
4. Write `mutants.json` with 4 to 6 realistic bugs in `files/` (boundary, default value, missing check, wrong
   branch). `selftest` checks that every `find` occurs exactly once; run `mutate` on an iteration to see them work.
5. Add the case to the tables above.
