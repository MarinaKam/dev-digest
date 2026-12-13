# Specs — cross-module specifications

This top-level `specs/` directory holds Spec-Driven Development (SDD)
specifications that span **two or more** modules. Single-module specs live
next to their module instead: keep a spec as close to the code it governs as
its scope allows.

| Spec scope | Location |
|---|---|
| `server` only | `server/specs/` |
| `client` only | `client/specs/` |
| `reviewer-core` only | `reviewer-core/specs/` |
| `e2e` only | `e2e/specs/` |
| `mcp-server` only | `mcp-server/specs/` |
| **cross-module (≥ 2 modules)** | `specs/` (here) |

## What a spec is

Specs are authored by the `spec-creator` agent
(`.claude/agents/spec-creator.md`).

A spec describes **what** a feature must do and **why**: the problem, goals
and non-goals, user stories, EARS acceptance criteria, edge cases,
cross-module interactions, and contracts. It deliberately stops short of
**how** to implement it (file-by-file tasks, layers, code): that is the
`implementation-planner` agent's Implementation Plan (`docs/plans/`). The
intended chain is:

```
spec-creator → spec (WHAT/WHY) → implementation-planner → plan (HOW) → implementer → code → plan-verifier
```

## Conventions

- **File name:** `YYYY-MM-DD-<kebab-feature-name>.md`
- **Spec ID** (in the header line): `SPEC-YYYY-MM-DD-<kebab-feature-name>`
- **Status lifecycle:** `draft` → `approved` → `implemented`
- **Acceptance criteria:** EARS, with stable IDs `AC-1`, `AC-2`, …; plans,
  tests and the verifier cite them.
- **Language:** specs are written in English (aligned with the rest of the
  repo docs).

A spec that replaces an earlier decision links it via the `Supersedes:`
header line.

## Specs

- [2026-12-12 — Eval Pipeline](eval-pipeline.md) (undated file name: the
  homework requires this exact path)
- [2026-12-06 — Project Context](2026-12-06-project-context.md)
- [2026-12-06 — Onboarding Generator](2026-12-06-onboarding-generator.md)
- [2026-12-06 — PR Why + Risk Brief](2026-12-06-pr-brief.md)
