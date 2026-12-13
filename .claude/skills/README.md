# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/` with a symlink at `.cursor/skills/ → ../.claude/skills` for Cursor compatibility. `.agents/skills` is a symlink to the same folder, which is where OpenAI Codex looks for skills. Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Dependency direction in a layered backend: ports with the consumer, domain rules without row types, transactions, table ownership, transport out of the core, import-boundary checks ([README](onion-architecture/README.md)) |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [frontend-architecture](frontend-architecture/SKILL.md) | Frontend | Where frontend code lives: folder strategy, component folders, constants, helpers vs utils vs lib, hooks placement, import boundaries, App Router route folders ([README](frontend-architecture/README.md)) |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [unit-testing](unit-testing/SKILL.md) | Full-stack | Rules for hermetic unit tests (`*.test.ts(x)`): clock, cleanup, mocks, LLM, snapshots ([evals](unit-testing/evals/README.md)) |
| [eval-from-failure](eval-from-failure/SKILL.md) | Shared | Turns a wrong unit test written by Claude into an eval case of the `unit-testing` skill |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [pr-self-review](pr-self-review/SKILL.md) | Shared | Reviews the open changes before a push or a pull request: runs the checks, routes changed files to the frontend and backend skills, and blocks on one critical finding. Enforced by a `PreToolUse` hook in `.claude/settings.json`; folder map in `.claude/pr-self-review.config.json` ([README](pr-self-review/README.md)) |
| [run-plan](run-plan/SKILL.md) | Shared | Implements an approved `implementation-planner` plan: implementers by the `Depends-on` DAG (parallel by Owned paths in multi-agent mode), architecture-reviewer ‖ plan-verifier, bounded fix loop (`max-fix`, default 3); spec-creator and the planner run separately; started only by the user with `/run-plan plan:<path>` ([README](run-plan/README.md)) |
| [engineering-insights](engineering-insights/SKILL.md) | Shared | Appends non-obvious lessons to the module's `INSIGHTS.md` during a session |
| [workflow-retro](workflow-retro/SKILL.md) | Shared | Retro of a multi-agent run (`/workflow-retro`, `--deep` for exact numbers from the session journals): metrics per agent (tokens, cache %, parallelism, resumes, duplicated reads, failures, cost with prices from `claude-api`), analysis, concrete recommendations; proposes agent changes, never edits them; appends one line to `docs/retros/ledger.md` |
| [demo-video](demo-video/SKILL.md) | Shared | Records a demo video of the web app from a scenario in `docs/demos/` (needs `agent-browser` and `ffmpeg`) |
| [lesson-analysis](lesson-analysis/SKILL.md) | Shared | Turns a course lesson/homework (LMS text, videos, screenshots, design) into a verified requirements file: frames + scene changes, whisper transcript, parallel frame subagents, independent re-check, decisions list (needs `ffmpeg`, `whisper-cli`) ([README](lesson-analysis/README.md)) |

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
