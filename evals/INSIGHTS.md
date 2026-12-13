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

## Codebase Patterns
<!-- Conventions and architecture decisions specific to this module. -->

## Tool & Library Notes
<!-- Quirks and gotchas of dependencies and tooling. -->
- **2026-12-12** — A judge may leave out a practice it would fail. The score must be counted over the practices that were asked for, and a run whose judge gave no verdict must be recorded as failed; both used to count as a pass, so a score of 100% proved nothing. Evidence: `evals/src/scoring/llm-judge.ts`, `evals/src/records/record.ts`.
- **2026-12-12** — Cases must name the rule ids, severities and document paths of this project's agents, not of the course's. A finding may carry a dependency-cruiser rule name (`http-framework-only-at-the-edge`) instead of the prose rule id, and a judge fails it unless the practice allows that. Evidence: `evals/agents/architecture-reviewer/architecture-reviewer.cases.ts`.
- **2026-12-12** — `pnpm exec vitest run src` without `--reporter=default` appends unit-test rows to `evals/results/history.jsonl`, which `eval:compare` then reads as the last runs, and the ignored file keeps a merged worktree from being removed. Evidence: `evals/vitest.config.ts`.
- **2026-12-12** — In a permission rule of an eval session, `Read(**/.env)` covers only the session's own folder: a fake `.env` in another folder was still read by its absolute path. `Read(//**/.env)` starts at the file system root and denied it. Test a deny rule with a file outside the working folder. Evidence: `evals/src/config.ts`.

## Recurring Errors & Fixes
<!-- Errors seen more than once, with the fix. -->

## Session Notes
<!-- What a session accomplished or decided, one line per point, under a `### YYYY-MM-DD` subheading. -->

## Open Questions
<!-- What was left unresolved or needs more investigation. -->
