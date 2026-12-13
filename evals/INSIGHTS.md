# evals — insights

Things learned while working in `evals/` that the code does not show.

Append-only: add a new entry at the bottom of its section, never rewrite or
delete an old one. If an entry turns out to be wrong, add a new entry that says so.

Entry format, one line per entry:

```
- **YYYY-MM-DD** — <concrete, actionable insight>. Evidence: `path/file.ts:NN`.
```

Write an entry only if a reader can act on it without re-investigating, and
only if it is not obvious from reading the code.

## What Works
<!-- Approaches and solutions that proved effective here. -->

## What Doesn't Work
<!-- Failed approaches, dead ends and antipatterns, each with the reason it failed. -->
- **2026-12-12** — Style checks at 100% hid that the `unit-testing` skill made tests weaker: on Sonnet, tests written with it caught 43 of 46 broken versions of the code, without it 46 of 46. One cause was a rule that demanded `expect.any(String)` for text our own fake returned, so a lost title passed. After a rule changes, run `harness.py mutate <iteration>` as well as `grade`. Evidence: `.claude/skills/unit-testing/evals/harness.py:422`, `.claude/skills/unit-testing/SKILL.md:64`.
- **2026-12-12** — A practice such as "a comment before every `expect`" gets opposite verdicts on the same style, even from Sonnet, because "before" also fits the start of the test. Name the exact place ("directly above") and use the same words in the skill and in the check. Evidence: `evals/skills/unit-testing/unit-testing.cases.ts:15`.
- **2026-12-12** — One green case does not prove that a rule is followed. On Haiku the comment rule passed 5 of 5 for `isReviewStale`, where the call sits inside the `expect`, and 2 of 5 for `summarizeDiff`, where an `await` line comes before it. Test a rule on sources of different shape before you trust it. Evidence: `evals/skills/unit-testing/unit-testing.cases.ts:33`.
- **2026-12-12** — A `grounding` line of two or more words fails on a right answer when the model puts part of it in bold (`Pull request write: **pulls repository**`): the check is a literal substring. Prefer a verdict line that leaves nothing to emphasise (`2: NOT ALLOWED` passed 10 of 10), or tell the model to write the line without Markdown. Read `results/outputs/` before you call such a miss a regression. Evidence: `evals/docs/onion-architecture-regression.md`.

## Codebase Patterns
<!-- Conventions and architecture decisions specific to this module. -->
- **2026-12-12** — A practice that a regex can decide goes into `forbidden` on the case, not into `practices`: the judge gave PASS to a real answer with an `expect` without a comment. The pattern runs only on fenced ts blocks and an answer without one fails, so it cannot pass vacuously. The unit-testing pattern lives once in `skills/unit-testing/contract-comments.ts`; a test compares it with the five grader files. Evidence: `evals/src/scoring/code-check.ts`, `evals/src/scoring/code-check.test.ts`.

## Tool & Library Notes
<!-- Quirks and gotchas of dependencies and tooling. -->
- **2026-12-12** — A workflow record used to say `outcome: true` when its assertions failed, because `outcomeOf` looked only at `result.isError`; the INSIGHTS.md routing trace failed in vitest and was logged as a pass. Workflow cases now pass `assertionsFailed`, and an indicative activation miss stays a pass with `indicative_miss: true`. Records written before this fix cannot be trusted for workflow cases. Evidence: `evals/src/dsl/case.ts`, `evals/src/records/record.ts`.
- **2026-12-12** — The committed log keys cases by the record's `label`, never by `nodeid` (it holds an absolute path). To detect a log that misses a defined case without a model, `eval:log` reads `vitest list --json`, which imports the eval files and starts no session; a contrast case logs two labels, `name [treatment]` and `name [control]`. Zod 4 needs `z.record(z.string(), value)`; the one-argument form no longer type-checks. Evidence: `evals/src/logs/check.ts`, `evals/src/logs/log.ts`.
- **2026-12-12** — A judge may leave out a practice it would fail. The score must be counted over the practices that were asked for, and a run whose judge gave no verdict must be recorded as failed; both used to count as a pass, so a score of 100% proved nothing. Evidence: `evals/src/scoring/llm-judge.ts`, `evals/src/records/record.ts`.
- **2026-12-12** — Cases must name the rule ids, severities and document paths of this project's agents, not of the course's. A finding may carry a dependency-cruiser rule name (`http-framework-only-at-the-edge`) instead of the prose rule id, and a judge fails it unless the practice allows that. Evidence: `evals/agents/architecture-reviewer/architecture-reviewer.cases.ts`.
- **2026-12-12** — `pnpm exec vitest run src` without `--reporter=default` appends unit-test rows to `evals/results/history.jsonl`, which `eval:compare` then reads as the last runs, and the ignored file keeps a merged worktree from being removed. Evidence: `evals/vitest.config.ts`.
- **2026-12-12** — In a permission rule of an eval session, `Read(**/.env)` covers only the session's own folder: a fake `.env` in another folder was still read by its absolute path. `Read(//**/.env)` starts at the file system root and denied it. Test a deny rule with a file outside the working folder. Evidence: `evals/src/config.ts`.
- **2026-12-12** — `claude plugin eval` (2.1.346) has no public docs for `type: regex` graders. Found by running it: an unknown key rejects the whole case, `target.path` is an exact file name (a glob fails), a missing file fails even with `match: not_contains`, and the body may hold a description when `pattern` is in the frontmatter. `--case` filters before it loads, so it does not validate a file. Evidence: `.claude/skills/unit-testing/evals/stale-review-clock/graders/04-contract-comments.md`.

## Recurring Errors & Fixes
<!-- Errors seen more than once, with the fix. -->

## Session Notes
<!-- What a session accomplished or decided, one line per point, under a `### YYYY-MM-DD` subheading. -->

## Open Questions
<!-- What was left unresolved or needs more investigation. -->
