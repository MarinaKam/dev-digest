# DevDigest Agents

Custom Claude Code subagents for the DevDigest project. Each agent is a Markdown
file with YAML frontmatter (`name`, `description`, `model`, `tools`, optional
`disallowedTools`, `maxTurns`, `skills:`) plus a system-prompt body. Claude
routes work to an agent based on its `description`, so the descriptions are
written as trigger rules ("Use proactively when...").

This file is a map of the set. The rules themselves live in each agent file; do
not copy them here.

## Agents

| Agent | Model | Role | Tools | Writes? | Input | Output |
|---|---|---|---|---|---|---|
| [`researcher`](researcher.md) | sonnet | Read-only research in the repo (code, docs, git history) and on the web | Read, Grep, Glob, Bash (read-only by rule), WebSearch, WebFetch | No | One concrete question with a scope | Structured report (Project / Internet) with evidence and a "Not found / gaps" list, or a clarification block |
| [`brainstorm`](brainstorm.md) | opus | Read-only comparison of 2-4 approaches (always including "defer") before a plan is written | Read, Glob, Grep, Bash (read-only, guarded), WebSearch, WebFetch | No | A problem or change with more than one reasonable approach | "Brainstorm result": options table with implementation, rollback and maintenance cost, recommendation, open questions with defaults, hand-off for the implementation planner |
| [`spec-creator`](spec-creator.md) | opus | Writes ONE feature spec (what and why, EARS acceptance criteria) from the sources the user gives; analyses designs for missing states, corner cases, module communication and UX. Never plans or codes | Read, Glob, Grep, Bash (read-only by rule), Write | Only `specs/` (cross-module) and `<module>/specs/` (prompt rule, no hook) | A brief plus design sources (Figma exports, screenshots, design HTML, `docs/plans/`, code) | Round 1: "Spec-creator: questions" (blocking questions, proposals, inline questions); round 2: the spec file `YYYY-MM-DD-<slug>.md` with `Status: draft` + "Spec-creator result" |
| [`implementation-planner`](implementation-planner.md) | opus | Read-only architect; answers HOW and in WHAT ORDER for an approved spec. Checks the spec is ready (no open `[NEEDS CLARIFICATION]`, AC-IDs), recommends the technical approach, chooses single- vs multi-agent execution itself (asks only on a close call). Never clarifies requirements or writes specs | Read, Glob, Grep, Bash (read-only, guarded), Agent, Skill, Write and Edit (plan file only) | Only `docs/plans/<feature>.md` | A spec from `spec-creator` (`specs/` or `<module>/specs/`) | Round 1: "Plan readiness" block (verdict, blockers back to spec-creator, AC coverage preview, technical questions, recommendations, chosen execution mode). Round 2: plan file path + summary; plan with execution mode, decisions, AC coverage table, phased tasks (Type · Skills · Owned paths · Depends-on · Covers AC-IDs · Acceptance), red-flags check |
| [`implementer`](implementer.md) | sonnet | Implements ONE task of a plan (backend, UI or core), self-verifies | Read, Glob, Grep, Edit, Write, Bash, Skill, Agent | Yes, only the task's Owned paths | An excerpt brief: one task T# plus the plan sections it cites (decisions, gotchas, other tasks' owned paths) | "Implementer result": changed files, skills applied, quoted check output, not verified, out of scope, commands for the user |
| [`test-writer`](test-writer.md) | sonnet | Adds unit/integration tests for `server/`, `reviewer-core/` and `client/` components; never changes production code | Read, Glob, Grep, Edit, Write, Bash, Skill, Agent | Yes, only test files, fixtures and `INSIGHTS.md` (hook-enforced) | A target (feature, files or gap) to cover | "Test-writer result": test files added, quoted checks, old-code failure evidence, production defects found (not fixed), missing doubles (not added), not verified |
| [`architecture-reviewer`](architecture-reviewer.md) | sonnet | Read-only structure review of the changed files against the written project rules: inward-only dependencies, DI, table ownership, reviewer-core isolation, shared contracts | Read, Glob, Grep | No | The changed file set from `/run-plan` (asks for it and stops when missing; no `git diff`) | "Architecture review": docs read, file set, findings table (severity, rule, file:line, evidence, rule source), accepted deviations seen, not run |
| [`security-reviewer`](security-reviewer.md) | opus | Read-only review of the changed code for exploitable problems, including prompts and model calls | Read, Glob, Grep, Bash (read-only, guarded) | No | The changed files, or named files to audit in full | "Security review": file set, findings table (severity, category, file:line, source -> sink trace, exploit, fix, confidence), needs manual verification, pre-existing (not rated), verdict |
| [`plan-verifier`](plan-verifier.md) | sonnet | Read-only check of finished code against every requirement and task of a plan or spec | Read, Glob, Grep, Bash | No | A plan in `docs/plans/` or a spec in `<package>/specs/`, plus a base ref | "Plan verification": traceability matrix with `path:line` evidence, implicit requirements, integrity findings, scope creep, checks run |
| [`doc-writer`](doc-writer.md) | sonnet | Writes or updates Markdown docs with Mermaid diagrams where a reader would look for them | Read, Glob, Grep, Write, Edit, Bash, Skill, Agent | Yes, only `*.md` (hook-enforced) | A feature, plan, spec or notes to document | "Doc-writer result": files written, claims needing human input, diagram checks, index updated, not done |

## Intended workflow

```
you / main session — researcher (sonnet) and brainstorm (opus) answer questions at any stage
   ├─ spec-creator (opus), run by hand → round 1: blocking questions + proposals ⇄ user
   │    round 2: → specs/ or <module>/specs/<YYYY-MM-DD-slug>.md (draft) → the user approves it
   ├─ implementation-planner (opus), run by hand → round 1: readiness + approach + execution mode ⇄ user
   │    (not ready → back to spec-creator)
   │    round 2: → docs/plans/<feature>.md (mode + AC coverage + phased tasks with Owned paths · Depends-on · Covers · Acceptance)
   │    → the user reviews the plan (DAG, Owned paths, Acceptance)
   └─ /run-plan plan:docs/plans/<feature>.md [mode:] [max-fix:], in a fresh session started in a sibling worktree (main session orchestrates):
        ├─ worktree and plan check → locked installs → baseline
        ├─ single-agent: 1× implementer per phase, tasks in DAG order
        │  multi-agent:  N× implementer (sonnet, parallel) per wave, one task each, inside its Owned paths
        │  each writes the tests its AC coverage rows name (RTL for UI tasks) — test-writer is off for now
        ├─ one full check run, compared with the baseline
        ├─ in parallel, fresh context, read-only, on the diff:
        │    ├─ architecture-reviewer (sonnet) — written project rules only, each finding cites one
        │    └─ plan-verifier (sonnet)          — traceability matrix against the plan
        ├─ fix loop: implementer per owning task → checks → re-review of the changed files only
        │    at most max-fix rounds (default 3), stops early without progress, then the run stops for the user
        └─ commits → pr-self-review and fixes → push and pull request (main session only) → report
             the user reviews the diff in the pull request; a branch that needs a demo video stops before the push
```

The pipeline follows Claude Code's recommended **Explore → Plan → Implement**
loop: research and planning run before any code, implementers run during
Implement, and review stays a separate fresh-context step. Implementers share
the run's one worktree and branch, so parallel safety comes from non-overlapping
Owned paths in the plan. No subagent commits, pushes, opens the running app
(`:3000`/`:3001`) or touches the development database.

## `researcher`

**What it does.** Answers one concrete question about this repository or about
external sources. If the question is vague, it returns up to four clarifying
questions with defaults instead of searching. Every claim carries a `path:line`,
a commit (`<sha> <subject>`) or a URL; what it did not find goes into
"Not found / gaps".

**Permissions.** No Write/Edit/NotebookEdit; `Agent` and `Skill` are denied, so
it cannot run deep-research or spawn agents. Bash is allowed for reading
(`git log/blame/show`, `ls`, `grep`, `find`); every Bash call goes through the
`agent-bash-guard.mjs` allowlist (profile `read`), which refuses writes,
redirects, expansions and other programs. `maxTurns: 30`.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — tool allowlist / denylist, `maxTurns`, nesting on by default
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — a tool list, not the prompt, makes an agent read-only; Bash can write

## `brainstorm`

**What it does.** Takes a change that has more than one reasonable approach and
compares two to four options before the implementation planner starts. Each option gets an
implementation, rollback and maintenance cost and a main risk, with `path:line`
or URL evidence. "Defer / leave as is" is always one of the options. It ends
with a recommendation, open questions that each have a default, and what the
implementation planner should take over.

**Skill routing.** Preloads `onion-architecture`, `frontend-architecture`,
`typescript-expert` and `security`, so an option is checked against the rings,
the client layout, the contracts and the trust boundaries that are expensive to
change later.

**Permissions.** No Write/Edit/NotebookEdit; `Agent` and `Skill` are denied.
`WebSearch`/`WebFetch` are bounded to a few queries, as for `researcher`. Bash
goes through the `agent-bash-guard.mjs` allowlist (profile `read`). `maxTurns: 30`.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — short `description` as a routing trigger, detail in the body
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — Explore → Plan → Implement; decide the approach before code
- [Claude prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) — give the reason behind a rule, keep the role to a sentence, avoid capitalised emphasis that over-triggers

## `implementation-planner`

**What it does.** Turns an approved spec from `spec-creator` into an
Implementation Plan: **how** to build it and **in what order**; the what and
why stay in the spec. Every run has two rounds. **Round 1, always:** it checks
the spec is ready to plan (no open `[NEEDS CLARIFICATION]`, every AC has an ID
and is checkable, no contradiction with the code); a spec that is not ready
goes back to `spec-creator` with the blockers, and no plan is written. For a
ready spec it previews which module covers each AC, gives up to five technical
recommendations and 0-4 technical questions with defaults, and asks whether
the plan runs **multi-agent** (parallel implementers) or **single-agent** (one
pass). A subagent cannot talk to the user, so it returns that "Plan readiness"
block and stops; the main session asks the user and resumes it with the
answers. **Round 2:** it reads the touched packages (`AGENTS.md`,
`INSIGHTS.md`, `docs/`), decides contracts first, and writes a phased plan to
`docs/plans/<feature>.md` in English. Every task has a `Covers:` line with its
AC-IDs, and an AC coverage table maps AC → tasks → test, which is the matrix
`plan-verifier` checks at the end. Heavy searching can be delegated to
`researcher`.

**Not its job.** Clarifying requirements or writing and editing specs. A
requirement-level idea goes to `spec-creator` as a note.

**Skill routing.** Preloads only the architecture skills
(`onion-architecture`, `frontend-architecture`, `typescript-expert`) plus
`mermaid-diagram`. A task's `Skills to use` names the practice skills by name;
the implementer loads them. The planner loads one through `Skill` only when a
plan decision depends on its content.

**Permissions.** Write only for the plan file — enforced by a `PreToolUse` hook
in its frontmatter (`.claude/hooks/agent-path-guard.mjs`, allowed pattern
`^docs/plans/[^/]+\.md$`; it also refuses symlinked targets and fails closed).
Bash for reading only, through `agent-bash-guard.mjs` (profile `read`); it does
not run checks or tests — `/run-plan` records the baseline right before the
implementers start. Never dev servers, migrations, seeds or the dev database. Hotspot files (`container.ts`,
`modules/index.ts`, `mocks.ts`, shared contracts + mirror, i18n) get one owner
task, never two parallel ones.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — `description` as a routing trigger, `skills:` preload
- [Skills](https://code.claude.com/docs/en/skills) — preload injects the full skill body; `disable-model-invocation` skills cannot be preloaded
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — Explore → Plan → Implement; a written spec as the definition of done
- [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) (Anthropic, 2025-06) — stronger model for the lead, cheaper for workers; clear briefs with objective, output format and boundaries
- [Plan-Driven Task Decomposition](https://se-ml.github.io/agentic_patterns/03-plan-driven-task-decomposition/) — tasks with narrow objectives, explicit dependencies and a verification point (community)
- [Hooks reference](https://code.claude.com/docs/en/hooks) — a frontmatter `PreToolUse` hook runs only while this agent is active; exit code 2 blocks the call and stderr is the reason; project-agent hooks need a trusted folder
- Course lesson L03 (Anti-Patterns) — rely on a deterministic hook, not a text rule, where a boundary must hold

## `implementer`

**What it does.** Implements exactly one task: reads the package `INSIGHTS.md`
and `AGENTS.md`, applies the skill set for the task's `Type`, edits only its
Owned paths, runs the package checks (typecheck → lint → unit tests;
`pnpm lint:arch` after an import change in `server/`; integration tests for a
route or query change when Docker is available) until green, and records new
insights. When the plan and the code disagree it stops with `NEEDS_CONTEXT` or
`BLOCKED` instead of improvising; a failure in another task's file is reported
as `foreign, in progress`, not fixed. Its report starts with
`Status: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED`.

**Skill routing.** No skills are preloaded. The implementer loads through the
`Skill` tool exactly the skills its task lists under `Skills to use`, plus
`engineering-insights` and `security`. `security` stays always on: it costs about
3.3k tokens, and code written secure by construction is cheaper than a finding
later. When the task lists no skills, the body's per-Type table applies:
backend (fastify, drizzle, postgresql, zod, onion, security), ui (next, react,
react-testing-library, frontend-architecture, security), core (zod,
typescript-expert, security), always (typescript-expert, security,
engineering-insights). The loaded skills are named under "Skills applied" in
the report. The reason for dropping the preload: twelve skills were about 28k
tokens at every start, and an implementer that made four tool calls still cost
about 99k.

**Briefing an implementer.** Give it an excerpt, not the plan file: the task
block plus the plan sections the task cites (decisions, gotchas, the other
tasks' owned paths). A whole plan is about 14.5k tokens and most of it belongs
to other tasks. The implementer opens the plan file only for a section the brief
names but does not include.

**Permissions.** Writes code inside Owned paths only. Never lock files, existing
migrations, `.env`, existing shared contracts (unless assigned; mirrored into
`client/`), `git add/commit/push` or `biome lint --write`. The locked install in a
sibling worktree (root [`AGENTS.md`](../../AGENTS.md) "Sibling worktrees") is
allowed; any other install and migrations are handed to the user.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — `skills:` preload, model per role
- [Run parallel sessions with worktrees](https://code.claude.com/docs/en/worktrees) — a worktree branches from the default branch, so this set uses Owned paths on one branch instead
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — give the agent a check to run and ask for its output; review in a fresh context, not by the author
- Project rules: root [`AGENTS.md`](../../AGENTS.md) — "Verify a change", "Do not touch", shared-contract mirror; [`server/AGENTS.md`](../../server/AGENTS.md) — `pnpm lint:arch` after an import change
- [superpowers: subagent-driven-development](https://raw.githubusercontent.com/obra/superpowers/main/skills/subagent-driven-development/SKILL.md) — implementer status values (`DONE … BLOCKED`); stop instead of improvising when the brief does not match (community)

## `test-writer`

**What it does.** Adds or extends tests for the backend (vitest, `inject()`
route tests, integration tests), `reviewer-core` and `client/` components
(React Testing Library); e2e flows are out of scope. Reads `TESTING.md` and the
package `AGENTS.md`/`INSIGHTS.md` first, then runs the suite and typecheck. A
test that exposes a defect is reported under "Production defects found (not
fixed)"; missing doubles or helpers (`mocks.ts`, `ContainerOverrides`) are
reported, not added. A new test must fail on the old code, and the report shows
that evidence.

**Skill routing.** Preloads `react-testing-library` (client), `fastify-best-practices`
(route tests), `drizzle-orm-patterns` (integration queries), `zod` (contract
fixtures), `onion-architecture` (which seam to test), `typescript-expert`,
`security` and `engineering-insights`.

**Permissions.** `Write`/`Edit` only on test files, test fixtures and
`INSIGHTS.md`, enforced by a `PreToolUse` hook in its frontmatter
(`.claude/hooks/agent-path-guard.mjs` with path patterns). Bash goes through the
`agent-bash-guard.mjs` allowlist (profile `checks-install`: the checks plus the
locked install in a sibling worktree). `Agent` is limited by rule to `researcher`.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — `skills:` preload, tool lists, frontmatter hooks
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — give the agent a check to run and ask for its output
- [Hooks reference](https://code.claude.com/docs/en/hooks) — a frontmatter `PreToolUse` hook blocks a write outside the allowed paths
- Project rules: [`TESTING.md`](../../TESTING.md), [`server/AGENTS.md`](../../server/AGENTS.md)
- [arXiv 2602.00409](https://arxiv.org/html/2602.00409v1) — coding agents over-mock; put mocking guidance in the agent configuration
- [Vitest: writing tests with AI](https://vitest.dev/guide/learn/writing-tests-with-ai) — AI tools tend to over-mock; state the constraint explicitly
- [When AI-generated tests pass but miss the bug](https://dev.to/jamesdev4123/when-ai-generated-tests-pass-but-miss-the-bug-a-postmortem-on-tautological-unit-tests-2ajp) — tautological tests; a test must name a bug it would catch (community)

## `architecture-reviewer`

**What it does.** Checks structure only, on the changed files: inward-only
dependencies, dependency injection, table ownership, `reviewer-core` isolation
and use of the shared contracts, on the server and in the client. Every finding
cites a written rule (a file plus section heading, or a dependency-cruiser rule
by name); with no rule broken there is no finding. Accepted deviations listed in
`server/AGENTS.md` "Dependency direction" are not flagged. Severity scale:
`CRITICAL / WARNING`, plus `info`. Without Bash it cannot run
`git diff`, so it asks the caller for the file set.

**Skill routing.** Preloads `onion-architecture` (server rings) and
`frontend-architecture` (client placement) only. It does not preload `security`: exploitability, injection,
auth and secret leaks belong to `security-reviewer`. The structural rule
`secrets-via-provider` stays here. A written project rule beats a skill.

**Permissions.** Strictly read-only: tools are `Read, Glob, Grep`; `Write`,
`Edit`, `NotebookEdit`, `Bash`, `Agent` and `Skill` are denied. It cannot run
`pnpm lint:arch`, so it lists that as "Not run" for the caller.

**Scope and boundary.** It checks only the changed files it is given and reads
only the `AGENTS.md` of their packages (plus `.dependency-cruiser.cjs` for
server and reviewer-core files); no specs, plans, `docs/` or `INSIGHTS.md`. It
checks written project rules only. The practice skills (Fastify, Drizzle,
React, Next, TypeScript) belong to the bucket reviewers of `/pr-self-review`,
so the same review is not paid for twice.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — tool allowlist / denylist, `skills:` preload
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — review in a fresh context, not by the author
- Project rules: [`server/AGENTS.md`](../../server/AGENTS.md) "Dependency direction", [`server/.dependency-cruiser.cjs`](../../server/.dependency-cruiser.cjs), [`client/AGENTS.md`](../../client/AGENTS.md) "Architecture"

## `security-reviewer`

**What it does.** Reviews the changed code only, and reports a finding when it
has traced an attacker-controlled input to a sink and checked the control in
between. Each finding has a `file:line`, a severity (`CRITICAL / HIGH / MEDIUM /
LOW`), the source → sink trace, an exploit scenario and a suggested fix in
words. Medium-confidence items go to "Needs manual verification", a problem in
untouched code is listed once under "Pre-existing (not rated)". The verdict is
`blocked` on any `CRITICAL` or `HIGH`. A section "Prompts and model calls"
covers prompt injection (LLM01), disclosure through prompts, outputs and logs
(LLM02), system-prompt leakage (LLM07) and handling of model output (LLM05)
against the project's controls: `wrapUntrusted`, `INJECTION_GUARD`,
`groundFindings`, `SecretsProvider`, `redactSecrets` and the `prompt: assembled`
log that carries sizes and hashes only.

**Skill routing.** Preloads `security`, `typescript-expert`,
`fastify-best-practices`, `drizzle-orm-patterns` and `react-best-practices`. The
`security` skill is written for Express and MongoDB, so the agent body maps it
to Fastify with Zod, Drizzle on Postgres, workspace scoping, the safe text
fetcher and clone paths. This is the agent that owns exploitability;
`architecture-reviewer` no longer preloads `security`.

**Permissions.** No Write/Edit/NotebookEdit; `Agent` and `Skill` are denied.
Bash is allowed so it can find the change with `git diff` and `git log`, and
goes through the `agent-bash-guard.mjs` allowlist (profile `read`), which refuses
writes. It does not run tests or builds.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — tool allowlist / denylist, `skills:` preload
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — review in a fresh context, not by the author
- [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/) — LLM01 prompt injection, LLM02 sensitive information disclosure, LLM05 improper output handling, LLM07 system prompt leakage
- [Mitigate jailbreaks and prompt injections](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks) — untrusted input in labelled delimiters, treated as data
- [Reduce prompt leak](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-prompt-leak) — no secrets in a prompt, assume it can be extracted
- [Claude prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) — reasons instead of capitalised absolutes
- Project rules: root [`AGENTS.md`](../../AGENTS.md), [`server/AGENTS.md`](../../server/AGENTS.md) "Conventions" (workspace scoping, `SecretsProvider`)

## `plan-verifier`

**What it does.** Takes an Implementation Plan or a spec and builds a traceability
matrix: one row per requirement and per task, with `path:line` evidence and a
test `path:line` when the item names a test. It adds implicit requirements, an
integrity pass (weakened or skipped tests, edits outside Owned paths, orphan
requirements), scope creep against "Out of scope", and the checks it ran.
"Known limits" items are listed as accepted, not as missing. A green build is
not a met requirement. Integration tests (Docker) run only when the caller asks.

**Skill routing.** Preloads `typescript-expert`, `onion-architecture` and
`frontend-architecture` to read types, server rings and client placement
correctly; it does not review style.

**Permissions.** No `Edit`, `Write` or `NotebookEdit`; `Agent` and `Skill` are
denied. Bash is allowed to run `git diff/log/show`, `grep` and the package checks,
through the `agent-bash-guard.mjs` allowlist (profile `checks`). The checks run
project code, so a strictly read-only agent would need no Bash (see
`architecture-reviewer`).

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — tool allowlist / denylist
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — a written spec as the definition of done; review in a fresh context
- Project rules: the plan template in [`implementation-planner.md`](implementation-planner.md), [`server/specs/README.md`](../../server/specs/README.md)
- [Keeping specs, tests and code in sync](https://dev.to/rosgluk/keeping-specs-tests-and-code-in-sync-in-ai-development-jm4) — stable requirement ids, each criterion maps to at least one test (community)
- [arXiv 2605.21384](https://arxiv.org/html/2605.21384v1) — passing visible tests is weak evidence that the spec is met (preprint)
- [arXiv 2609.19101](https://arxiv.org/pdf/2609.19101) — verbatim evidence for every verdict; re-run the original tests to catch weakened ones (preprint)

## `doc-writer`

**What it does.** Describes what DevDigest does now, in Markdown, in the place
a reader would look: the package `docs/` folder, the package README or
`TESTING.md`. It reads the package `AGENTS.md`/`INSIGHTS.md` and 2-3 existing
docs, then the code itself (a plan alone is intent, not implementation). Every
claim is grounded in a source it read; an unknown rationale is written as
`[rationale not found — human input required]` and listed in the report. It
picks a Diátaxis type, follows each diagram with prose, and stamps a file it
creates or edits (`<!-- generated from: ... -->` / `<!-- updated from: ... -->`).
It does not write ADRs until a location is chosen: it stops and asks.

**Skill routing.** Preloads `mermaid-diagram` (diagrams), `typescript-expert`,
`onion-architecture`, `frontend-architecture` (describe structure correctly)
and `engineering-insights` (append-only `INSIGHTS.md`).

**Permissions.** `Write`/`Edit` only on `*.md` paths, enforced by a
`PreToolUse` hook (`agent-path-guard.mjs`, pattern `\.md$`); the prompt narrows
it further: never specs, `AGENTS.md`/`CLAUDE.md` (unless named),
`docs/agent-prompts/`, `docs/demos/` or `docs/plans/`. Bash is read-only by
rule only. `Agent` is limited by rule to `researcher`.

**Based on:**
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents) — frontmatter hooks, `skills:` preload
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) — keep project rules in files the agent reads
- Project rules: `<package>/docs/README.md` (the docs index of each package), the `mermaid-diagram` skill
- [Diátaxis in five minutes](https://www.diataxis.fr/start-here/) — four documentation types: tutorial, how-to, reference, explanation
- [MADR](https://adr.github.io/madr) — ADR sections (Nygard: Title, Status, Context, Decision, Consequences), for when an ADR location is chosen
- [Mermaid syntax reference](https://cdn.jsdelivr.net/gh/knsv/mermaid@11.0.0/docs/intro/syntax-reference.md) — reserved words such as `end`, quoting special characters in labels

## Anti-patterns (course lesson L03) and how this set avoids them

| Anti-pattern | How this set handles it |
|---|---|
| Giving an automated reviewer `Write` or `Edit` without separate control and confirmation | `architecture-reviewer` has only `Read, Glob, Grep`; `brainstorm`, `security-reviewer` and `plan-verifier` have no `Write`/`Edit`. Fixes are made by `implementer` after the user decides. |
| Creating an agent for a role without its own responsibility, permissions and result | Each agent has a distinct `tools` list and a fixed `## Output format`; "Adding a new agent" below requires both. |
| Running many agents on dependent stages that will wait for each other anyway | `implementation-planner` orders tasks as a DAG and chooses single- vs multi-agent execution; only tasks without dependencies run in parallel. Reviewers run in parallel only after implementation. |
| Using an Agent Team for a one-file edit or a linear plan | The pipeline uses plain subagents from the main session (hub and spoke), no Agent Teams. |
| Letting several agents change the same file at once without a worktree or other isolation | Non-overlapping `Owned paths` per task; hotspot files (`container.ts`, `modules/index.ts`, `mocks.ts`, shared contracts + mirror, i18n) have one owner task (`implementation-planner` Hard rules). |
| Sending the full diff to the intent classifier and again to the main review | Intent Layer: the classifier gets file paths and hunk headers only, never change bodies (`docs/plans/intent-layer.md`). |
| Hiding a critical finding only because it is outside the PR scope | The reviewer prompt keeps one signal for a serious out-of-scope problem; `reviewer-core` `INJECTION_GUARD` says intent never turns a real defect into zero findings. |
| Relying on a text rule where a deterministic hook, schema or permission boundary is needed | Read-only is a tool allowlist, not a prompt line. `Write`/`Edit` of `implementation-planner`, `test-writer` and `doc-writer` are limited by the `agent-path-guard.mjs` hook. Bash of `researcher`, `brainstorm`, `security-reviewer`, `doc-writer` and `implementation-planner` (profile `read`) and of `plan-verifier` (profile `checks`) and `test-writer` (profile `checks-install`) goes through the `agent-bash-guard.mjs` allowlist hook: no `$`, backticks, redirection, `;`, subshells; no unquoted brace, glob or tilde expansion; only listed commands (no `uniq`, `rg`, `sed`, `awk`, `xargs`, interpreters); write-capable options of listed commands (`git --output`, `find -delete`, `sort -o`, abbreviations and clustered short flags included) are refused; test-runner arguments are an allowlist after `--` (`--exclude`, `-t`, `--reporter=default|verbose|dot`), so package-manager config flags (`--node-options`, `--script-shell`, `--config.*`) never pass; tests in `agent-bash-guard.test.mjs`. Remaining gap: a test runner executes project code with full rights (test-writer's own tests could write files); only an OS sandbox closes that. |

## Adding a new agent

1. Create `.claude/agents/<name>.md`; `name` equals the file stem.
2. Write `description` as a trigger rule and keep it short — every description
   is loaded in every session.
3. Give an explicit `tools` list. A reviewer or other read-only agent gets no
   Write/Edit and, if it must be strictly read-only, no Bash. Do not add
   `memory:` to a read-only agent: it enables Write and Edit.
4. List only skills that exist under `.claude/skills/` and do not set
   `disable-model-invocation: true`.
5. Body: `# Title` → `## Hard rules` → method/workflow → fixed `## Output format`.
6. Add a row and a section here with the sources it is based on.
7. A new file is picked up by the running session; edits to an already-loaded
   agent need a session restart before you test them.
