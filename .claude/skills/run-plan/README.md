# run-plan

Version 2.0.0

## Need

The Spec-Driven flow is `spec-creator` → `implementation-planner` →
implementation. The first two run by hand, each with its own review by the
user. The plan already holds the execution mode, the phases, the `Depends-on`
DAG, the `Owned paths` and the per-task skills and acceptance. Retyping that
in a new chat costs tokens and invites mistakes: a forgotten `Depends-on` puts
two parallel implementers on one file. This command runs the plan.

## Usage

```
/run-plan plan:docs/plans/<feature>.md
/run-plan plan:docs/plans/<feature>.md mode:single max-fix:2
```

| Token | Meaning | Default |
|---|---|---|
| `plan:<path>` | the approved plan | required |
| `mode:multi\|single` | overrides the plan's execution mode | the plan's |
| `max-fix:<n>` | fix-loop rounds after review | `3` |

`disable-model-invocation: true`: the run starts many agents, so only the user
starts it.

## Workflow

```mermaid
flowchart TD
  SC[spec-creator, by hand] --> IP[implementation-planner, by hand]
  IP --> RP[/run-plan plan:…/]
  RP --> E[check plan → baseline]
  E --> I[implementer × N<br/>waves along Depends-on<br/>tests named by the plan, RTL for UI]
  I --> C[full checks vs baseline]
  C --> R[architecture-reviewer ‖ plan-verifier<br/>both sonnet]
  R --> F{findings?}
  F -- yes, round ≤ max-fix and progress --> X[implementer per owning task] --> R
  F -- none --> H[report → /pr-self-review by the user]
  F -- limit or no progress --> U{user: one more round / accept / abort}
```

## Token choices (while the workflow is being run in)

- `test-writer` is off. Tests come from the implementers: each writes the
  tests the plan's `AC coverage` table names for its task, React Testing
  Library tests for UI tasks included. `plan-verifier` reports a missing test
  as `missing`, and the fix loop sends it back.
- No e2e runs; e2e ACs are listed for the user.
- `architecture-reviewer` and `plan-verifier` run on sonnet. Return one of them
  to opus if a run shows it missing findings.
- A re-review reads only the files the round changed plus the earlier
  findings; the loop stops early when a round makes no progress.

## Relationship to `pr-self-review`

`run-plan` builds and reviews a feature **before** the push: structure against
the written project rules (`architecture-reviewer`) and traceability against
the spec and the plan (`plan-verifier`). `pr-self-review` is the broad
pre-push gate the user starts: checks, the frontend and backend practice
skills, security, the shared-contract mirror. Run `run-plan` to build the
feature, then `/pr-self-review` as the last gate before pushing.

## Related

- Agents: `implementer`, `architecture-reviewer`, `plan-verifier`
  (`.claude/agents/`); input from `spec-creator` and `implementation-planner`.
- The `orchestrator` skill of the agent-kit plugin is the general main-session
  policy; it runs code-editing agents one after another. This project skill
  runs them in parallel when the plan says multi-agent, which non-overlapping
  Owned paths make safe. The project skill wins.

## Changelog

- 2.0.0 (2026-12-06) — implementation only: spec-creator and the planner run
  separately; test-writer off (implementers write the plan's tests, UI
  included); reviewers on sonnet; `plan:` / `mode:` / `max-fix:` arguments.
  Replaces the short-lived `sdd-run` skill.
- 1.0.0 (2026-12-06) — first version: plan execution with test-writer and a
  two-round fix loop.
