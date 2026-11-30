# New subagents: test-writer, architecture-reviewer, plan-verifier, doc-writer — Development Plan

## Overview

Lab step 5 adds four Claude Code subagents to `.claude/agents/` and updates the
agent map `.claude/agents/README.md`. They extend the existing pipeline
(`researcher` → `planner` → `implementer`) with verification and documentation:

- `test-writer` writes unit and integration tests for the backend, the UI and
  `reviewer-core`, using the project's test skills, and never changes
  production behaviour.
- `architecture-reviewer` has no write access. It checks architectural
  boundaries and returns findings with evidence, each citing a written project
  rule.
- `plan-verifier` checks finished code against every item of a plan or spec and
  its requirements, using a traceability matrix. It does not swap that check for
  general advice.
- `doc-writer` describes implemented features and turns a plan or other material
  into documentation with diagrams. It knows which `docs/` section each kind of
  document belongs in.

The user-visible result: four new agent files that Claude can route to by
`description`, plus a README row and section for each of them. No product code
changes.

The course video is the reference (model, tools, skills, writes per agent). The
only differences from it are the repo-specific rules agreed for this project.
They are listed under "Deviations from the course video" in "Risks &
mitigations", and the user decides each one.

## Requirements

- R1: `.claude/agents/test-writer.md` exists: `model: sonnet`, tools
  `Read, Glob, Grep, Edit, Write, Bash, Skill, Agent`, and the eight video skills.
  It writes only test files (one explicit carve-out: an `INSIGHTS.md` append via
  `engineering-insights`). It covers `server/` (unit + `*.it.test.ts`),
  `reviewer-core/` and `client/` component tests, and verifies its own work with
  quoted suite + typecheck output.
- R2: `.claude/agents/architecture-reviewer.md` exists: `model: opus`, tools
  exactly `Read, Glob, Grep`, and the eight video skills. Its method has three
  steps (read the authoritative docs, announce the file set, check rule by
  rule). Every finding cites a written rule (`path` + section, or a
  dependency-cruiser rule name). Missing docs produce `rule: missing-reference-doc`
  and an unclear direction produces `rule: cannot-verify`, both `severity: info`.
  Accepted deviations are never flagged, and the report states that
  `pnpm lint:arch` was not run.
- R3: `.claude/agents/plan-verifier.md` exists: `model: opus`, tools exactly
  `Read, Glob, Grep, Bash` (no Edit/Write), and the three video skills. It builds
  a matrix REQ-ID → evidence `path:line` → status `done | partial | missing |
  cannot-verify`. A `done` verdict needs evidence first. A green build does not
  make a requirement met. A second pass covers the implicit requirements in
  `AGENTS.md`, and the report lists scope creep and weakened tests separately.
- R4: `.claude/agents/doc-writer.md` exists: `model: sonnet`, tools
  `Read, Glob, Grep, Write, Edit, Bash, Skill, Agent`, and the five video skills.
  It writes `.md` only, and every claim is grounded in a source; where no source
  gives the rationale it writes `[rationale not found — human input required]`.
  It reads 2–3 existing docs first, puts a provenance stamp on line 2, classifies
  each document by Diátaxis, and post-checks Mermaid syntax. A WHERE decision
  tree maps to this repo's real locations.
- R5 (house style, video plan R5): each new file has frontmatter `name` (equal
  to the file stem), `description` (a trigger rule starting `Use proactively`),
  `model`, `tools` and an optional `skills:` YAML list with an inline `#` comment
  on every item. The body runs `# Title` → `## Hard rules` → method/workflow →
  `## Output format`, with an optional "When you cannot…" tail.
- R6: every preloaded skill exists under `.claude/skills/<name>/SKILL.md`, and
  none has `disable-model-invocation: true`, so `pr-self-review` is never listed.
- R7 (agreed repo rules, in every agent): never open `localhost:3000` / `:3001`,
  a browser or the development database. No `git add/commit/push`. No installs,
  migrations or seeds: the agent hands the command to the user. Artifacts are in
  English. The agent uses this repo's paths (`<package>/AGENTS.md`,
  `<package>/INSIGHTS.md`, `server/src/modules/repo-intel/INSIGHTS.md`,
  `client/src/lib/hooks/`) and the verification commands of root `AGENTS.md`
  "Verify a change".
- R8: `.claude/agents/README.md` gets one table row and one
  `` ## `name` `` section per new agent (what it does, skill routing,
  permissions, "Based on:" source links). The "Intended workflow" block shows
  where the four agents run.

## Affected modules & contracts

- `.claude/agents/` — four new agent files plus an edit to `README.md`.
- `docs/plans/` — this plan (new folder).
- Product packages (`server/`, `client/`, `reviewer-core/`, `e2e/`): untouched.
- Contracts: none. `server/src/vendor/shared/` and its client mirror are not
  touched.

## Architecture changes

- `.claude/agents/test-writer.md` — agent config, writes code (tests only).
- `.claude/agents/architecture-reviewer.md` — agent config, strictly read-only
  (no Bash).
- `.claude/agents/plan-verifier.md` — agent config, read-only by tool list,
  plus Bash for reading and running checks.
- `.claude/agents/doc-writer.md` — agent config, writes Markdown only.
- `.claude/agents/README.md` — the map of the agent set.

Design rule for all four bodies: cite a project rule by **file plus section
heading** (for example `server/AGENTS.md` "Dependency direction") and a
dependency-cruiser rule by its `name`. Do not cite it by line number. Line
numbers drift with every edit to `AGENTS.md`, and a stale line ref in an agent
body points the agent at the wrong text. The line refs in this plan are
verified for today's tree and are there for the implementer only.

```mermaid
flowchart LR
  user([Main session]) --> researcher
  user --> planner
  planner -->|docs/plans/feature.md| implementer
  implementer -->|code + tests| testWriter[test-writer]
  testWriter --> archReviewer[architecture-reviewer]
  testWriter --> planVerifier[plan-verifier]
  archReviewer -->|findings| user
  planVerifier -->|traceability matrix| user
  planVerifier -->|all done| docWriter[doc-writer]
  docWriter -->|package docs + README| user
  user -->|user runs| prSelfReview[[/pr-self-review]]
```

The diagram shows the intended order after this step. `test-writer` runs after
an implementer, or on its own for coverage work. The two read-only verifiers run
on the finished diff in fresh contexts. `doc-writer` documents only what the
verifier found `done`. `/pr-self-review` stays the user's gate before a push.

## Phased tasks

### Phase 1 — four agent files (parallel)

T1–T4 own one file each and have no dependencies, so all four run concurrently.
The implementer writes the bodies in the house style of
`.claude/agents/implementer.md` (preloaded-skills paragraph, `## Hard rules`
bullets in bold-lead form, numbered workflow, fenced `## Output format`
template). Every task reuses the same common hard-rules block, adapted per
agent:

> No live app (`localhost:3000/3001`, a browser, the dev database: root
> `AGENTS.md` "Do not touch"). No git writes (`add/commit/push/stash/reset`, no
> branch switch). No installs, `pnpm db:generate`, `db:migrate` or seed: report
> the command for the user. Never edit lock files, existing migrations, `.env`,
> `server/clones/`, `biome.json`. Never run `biome lint --write`. Artifacts in
> English; reply in the language of the request.

#### T1 — test-writer

- Action: create `.claude/agents/test-writer.md`.
  - Frontmatter:
    `name: test-writer`. `model: sonnet`.
    `tools: Read, Glob, Grep, Edit, Write, Bash, Skill, Agent`.
    `skills:` react-testing-library (ui tests), typescript-expert (always), zod
    (contract fixtures), fastify-best-practices (route tests with `inject`),
    drizzle-orm-patterns (integration queries), onion-architecture (which seam
    to test), security (always), engineering-insights (always).
    `description:` "Use proactively to add or extend unit/integration tests for
    the Fastify/Drizzle backend (vitest), the reviewer-core LLM engine, or
    client components (React Testing Library). Writes only test files;
    self-verifies by running the suite + typecheck before finishing."
  - Body sections:
    1. `# Test writer` and a lede: "You write unit and integration tests … You
       add test coverage; you never change production behaviour."
    2. `## Hard rules`:
       - Write only test files: `server/test/**/*.test.ts`,
         `server/test/**/*.it.test.ts`, `reviewer-core/test/*.test.ts`,
         `client/src/**/*.test.tsx|ts`, `client/src/test/fixtures/**`.
       - One carve-out: an append to the package `INSIGHTS.md` through
         `engineering-insights`.
       - Do not edit test infrastructure: `server/test/setup/test-database-url.ts`,
         `server/test/helpers/pg.ts`, any `vitest.config.ts`,
         `client/src/test/setup.ts`. These guard the dev database (`669df36`).
         A needed helper change is reported.
       - A missing double in `server/src/adapters/mocks.ts` or a missing
         `ContainerOverrides` field is production source: report it, do not add
         it.
       - A test that fails because production code is wrong is reported as a
         finding. The agent never "fixes" the code and never weakens the
         assertion.
       - Bash is for running the suites and reading only (no redirects, no
         `sed -i`, no `tee`).
       - `Agent` may spawn only `researcher` (read-only lookups).
       - Plus the common block.
    3. `## Read first`:
       - `TESTING.md` "Philosophy", "Suite map", "Conventions".
       - The package `AGENTS.md` and `INSIGHTS.md` (and
         `server/src/modules/repo-intel/INSIGHTS.md` when the indexer is under
         test).
       - Two neighbouring tests of the same kind, read before writing.
    4. `## Where a test goes` (table):
       - Server hermetic → `server/test/<name>.test.ts`.
       - Server with database → `server/test/<name>.it.test.ts`. A test that
         imports `test/helpers/pg.ts` must use this suffix.
       - reviewer-core → `reviewer-core/test/<name>.test.ts`.
       - Client → `Name.test.tsx` next to the component, fixtures in
         `client/src/test/fixtures/`.
       - e2e flows are out of scope; refer them to the user.
    5. `## How to test here`:
       - Integration skeleton as in `server/test/reviews.it.test.ts`:
         `dockerAvailable()` + `describe.skip` guard, `startPg()`, `buildApp`
         with mocks, `seed`, helpers in `test/helpers/runs.ts`.
       - Doubles from `server/src/adapters/mocks.ts` (`MockLLMProvider`,
         `MockEmbedder`, `MockGitHubClient`, `MockGitClient`, …) injected through
         `ContainerOverrides`, not with `vi.mock` of internals.
       - reviewer-core: `MockLLMProvider` from the server mocks or an inline
         recording `LLMProvider` (`reviewer-core/test/run.test.ts`). Assert
         structure (finding count, severity strings, grounding drops, prompt
         sections), never LLM text, and no snapshots of model output.
       - Client: mock `fetch` or the hook layer, as `TESTING.md` "What each suite
         covers" and `client/AGENTS.md` "Conventions" describe; follow
         react-testing-library (userEvent, role queries).
       - Workspace scoping: a route test includes the other-workspace 404 case
         when the route takes an id (`server/AGENTS.md` "Dependency direction").
    6. `## Test quality bar`:
       - Each test names the regression it would catch.
       - A new test fails on the old code: show it, or say why not.
       - No tautological tests (asserting the mock's own return), no
         over-mocking (mock only the outside world), no coverage chasing
         (`TESTING.md`: "If a test wouldn't catch a class of regression we care
         about, we don't write it").
    7. `## Workflow`: read first → plan the cases (happy path + the edge that
       matters) → write → run → iterate until green → insights.
    8. `## Self-verify` (quote the output):
       - server: `pnpm typecheck`, `pnpm lint`,
         `pnpm exec vitest run --exclude '**/*.it.test.ts'`; plus
         `pnpm exec vitest run .it.test` for `*.it.test.ts`, otherwise report
         "not run: no Docker".
       - reviewer-core: `npm run typecheck && npm run lint && npm test`, then
         `pnpm typecheck` in `server/`.
       - client: `pnpm typecheck && pnpm lint && pnpm test`.
    9. `## Output format`: fenced "Test-writer result":
       - Added/changed test files, each with "catches: <regression>".
       - Verification table and quoted output.
       - Old-code failure evidence.
       - Production defects found (not fixed).
       - Missing doubles/helpers (not added).
       - Not verified.
       - Commands for the user.
    10. Tail: "When you cannot write a meaningful test" — say why (untestable
        seam, missing double), do not write a placeholder test.
- Module: `.claude/agents/`
- Type: core (agent config, Markdown)
- Skills to use: typescript-expert (frontmatter/YAML accuracy), react-testing-library, onion-architecture, engineering-insights — to state their rules correctly in the body without copying them
- Owned paths: `.claude/agents/test-writer.md`
- Depends-on: none
- Known gotchas:
  - `server/package.json` is `skip-worktree` (`TESTING.md` "Conventions"), so
    use `pnpm exec vitest run …`, not `test:unit` scripts.
  - The working tree has an uncommitted user edit in `server/vitest.config.ts`
    (`// @ts-ignore`); the agent must not touch it.
  - Edits to an already-loaded agent need a session restart before testing
    (memory "Agent definitions reload"); a new file loads live.
- Risk: medium. Bash plus Write can technically write any path; "test files
  only" is enforced by the prompt (see Risks).
- Acceptance:
  - `check_agent test-writer` (Testing strategy) prints nothing.
  - `grep '^tools:' .claude/agents/test-writer.md` prints exactly
    `tools: Read, Glob, Grep, Edit, Write, Bash, Skill, Agent`.
  - `grep '^model:' .claude/agents/test-writer.md` prints `model: sonnet`.
  - `require_tokens .claude/agents/test-writer.md '*.it.test.ts' 'mocks.ts' 'ContainerOverrides' 'startPg' 'describe.skip' 'TESTING.md' 'react-testing-library' 'test-database-url.ts' 'never change production behaviour' 'Output format' 'localhost:3000'` prints nothing.
  - `grep -c 'pr-self-review' .claude/agents/test-writer.md` prints `0`.

#### T2 — architecture-reviewer

- Action: create `.claude/agents/architecture-reviewer.md`.
  - Frontmatter:
    `name: architecture-reviewer`. `model: opus`. `tools: Read, Glob, Grep`.
    `disallowedTools: Write, Edit, NotebookEdit, Bash, Agent, Skill` (mirrors
    `researcher.md`).
    `skills:` onion-architecture (server rings), frontend-architecture (client
    placement), fastify-best-practices (edge), drizzle-orm-patterns
    (persistence), react-best-practices (client), next-best-practices (RSC
    boundary), typescript-expert (`import type`), security (secrets/boundaries).
    `description:` "Use proactively after a change and before a PR to check
    architectural boundaries (inward-only dependencies, DI, table ownership,
    reviewer-core isolation, shared-contract use) of the changed files.
    Read-only; returns findings that each cite a written project rule, never
    style or bug comments."
  - Body sections:
    1. `# Architecture reviewer` and a lede on independence: an agent that can
       write is tempted to fix instead of report.
    2. `## Hard rules`:
       - Read-only, no Bash.
       - Structure only, no style, naming or bug findings.
       - Every finding cites a rule. No rule found → no finding, or
         `cannot-verify`.
       - Never flag an accepted deviation: `server/AGENTS.md` "Dependency
         direction" → "Accepted deviations" (`AppError` with a status, services
         take the `Container`, services return the shared `snake_case`
         contract).
       - An existing leak in untouched code is not a finding for this change.
       - The three already-drifted `vendor/shared` files are pre-existing and
         are not reported as new.
       - Project rule beats skill: `client/AGENTS.md` "Architecture" — "Where a
         skill disagrees with this file, this file wins".
       - Plus the common block (no live app etc.).
    3. `## Step 1 — read the authoritative docs (every run)`, in order:
       - root `AGENTS.md`
       - `server/AGENTS.md`, `client/AGENTS.md`, `reviewer-core/AGENTS.md` for
         the touched packages
       - `server/.dependency-cruiser.cjs` (rule names + `comment` strings)
       - the preloaded skills
       - `server/src/modules/repo-intel/AGENTS.md` if the indexer is touched
       - specs/docs only if intent is unclear
       - the package `INSIGHTS.md`

       A missing doc becomes a finding with `severity: info` and
       `rule: missing-reference-doc`.
    4. `## Step 2 — the file set`:
       - Use the files the caller gave. Otherwise Glob/Grep the TypeScript files
         the caller names as changed. Without Bash the agent cannot read
         `git diff`, so it asks the caller for the list.
       - Announce the set before checking.
    5. `## Step 3 — checks, rule by rule`, each as `RULE: <id>` with its
       source:
       - server, from `server/AGENTS.md` "Dependency direction" / "Conventions"
         / "Gotchas": `inward-only-dependencies` (rings table, `import type`
         included), `port-with-consumer` (+ mock + `ContainerOverrides`),
         `no-row-types-outside-persistence` (`$inferSelect`),
         `single-table-writer`, `transaction-in-repository`,
         `workspace-scoping` (an id from another workspace is a 404),
         `di-through-container`, `secrets-via-provider`, `no-new-shim-logic`.
       - dependency-cruiser rules by name: `no-circular`,
         `orm-only-in-persistence`, `http-framework-only-at-the-edge`,
         `modules-do-not-import-adapters`, `vendor-sdk-only-in-adapters`,
         `adapters-do-not-import-modules`, `no-import-from-a-sibling-module`,
         `pure-module-files-stay-inside`, `review-engine-io-only-in-llm`,
         `review-engine-stays-pure`, checked by reading the imports.
       - reviewer-core, from `reviewer-core/AGENTS.md` "Conventions": no I/O
         outside `src/llm/` (grep `fetch(`, `process.env`, `node:fs`), contracts
         from `@devdigest/shared` and not redefined, no new severity level.
       - client, from `client/AGENTS.md` "Architecture" / "Conventions":
         `app/ → components/ → lib/, vendor/` direction, no cross-route
         `_components/` import, API only through `src/lib/api.ts` plus hooks
         in `src/lib/hooks/`, `@devdigest/ui` barrel only, no Server Actions /
         `route.ts`, thin `page.tsx`.
       - shared, from root `AGENTS.md` "Gotchas": a `server/src/vendor/shared`
         change is mirrored in `client/src/vendor/shared`.
       - An ambiguous direction gets `severity: info`, `rule: cannot-verify`.
    6. `## Severity`: `CRITICAL` (breaks a written MUST, blocks; root
       `AGENTS.md`: "One critical finding blocks"), `WARNING`, `SUGGESTION`,
       `info` (cannot-verify / missing doc).
    7. `## Output format`: fenced "Architecture review":
       - Docs read.
       - File set.
       - A findings table: `# | severity | rule | file:line | evidence (verbatim
         import/line) | rule source | why it matters`.
       - "Not run: `cd server && pnpm lint:arch` (no Bash), the caller runs it."
       - Accepted deviations seen and not flagged.
       - Verdict: pass / blocked.
    8. Tail: "When you cannot verify" → `cannot-verify` findings, never a guess.
- Module: `.claude/agents/`
- Type: core (agent config, Markdown)
- Skills to use: onion-architecture, frontend-architecture, typescript-expert, security — to phrase the checks so they match the skills' own rules and the project overrides
- Owned paths: `.claude/agents/architecture-reviewer.md`
- Depends-on: none
- Known gotchas:
  - `lint:arch` is `depcruise src --config .dependency-cruiser.cjs
    --ignore-known` (`server/package.json:13`). The known-violations file stays
    empty.
  - The cruiser leaves out the cycles through `src/platform/container.ts`;
    those are not findings (`server/AGENTS.md` "Dependency direction").
  - The re-export shims `src/platform/{prompt,grounding,structured}.ts` and
    `src/adapters/git/diff-parser.ts` are intended (`server/AGENTS.md`
    "Gotchas").
- Risk: low.
- Acceptance:
  - `check_agent architecture-reviewer` prints nothing.
  - `grep '^tools:' .claude/agents/architecture-reviewer.md` prints exactly
    `tools: Read, Glob, Grep`.
  - `grep -E '^tools:.*(Write|Edit|Bash|NotebookEdit)' .claude/agents/architecture-reviewer.md`
    prints nothing (exit 1).
  - `grep '^model:' .claude/agents/architecture-reviewer.md` prints `model: opus`.
  - `require_tokens .claude/agents/architecture-reviewer.md 'missing-reference-doc' 'cannot-verify' 'inward-only-dependencies' 'Accepted deviations' 'dependency-cruiser' 'lint:arch' 'review-engine-stays-pure' 'src/lib/api.ts' 'vendor/shared' 'CRITICAL' 'Step 1' 'Step 2' 'Step 3' 'Output format'` prints nothing.
  - Every cruiser rule name in the body exists in the config:
    `for r in $(grep -oE '\b(no-circular|orm-only-in-persistence|http-framework-only-at-the-edge|modules-do-not-import-adapters|vendor-sdk-only-in-adapters|adapters-do-not-import-modules|no-import-from-a-sibling-module|pure-module-files-stay-inside|review-engine-io-only-in-llm|review-engine-stays-pure)\b' .claude/agents/architecture-reviewer.md | sort -u); do grep -q "name: '$r'" server/.dependency-cruiser.cjs || echo "UNKNOWN $r"; done`,
    which prints nothing.

#### T3 — plan-verifier

- Action: create `.claude/agents/plan-verifier.md`.
  - Frontmatter:
    `name: plan-verifier`. `model: opus`. `tools: Read, Glob, Grep, Bash`.
    `disallowedTools: Write, Edit, NotebookEdit, Agent, Skill`.
    `skills:` typescript-expert (read types and signatures as evidence),
    onion-architecture (implicit server rules), frontend-architecture (implicit
    client rules).
    `description:` "Use proactively when an implementation claims to be done, to
    check the code against every requirement and task of its Development Plan
    (docs/plans/) or spec (<package>/specs/). Builds a traceability matrix with
    file:line evidence per item; read-only, never replaces the check with
    general advice."
  - Body sections:
    1. `# Plan verifier` and a lede: "build green ≠ requirement met".
    2. `## Hard rules`:
       - Read-only: Bash for `git diff/log/show`, `ls`, `rg`, and running the
         packages' check commands. No redirects, `sed -i` or `tee`.
       - Evidence before verdict: `done` needs a code `path:line` plus, where
         the item names one, a test `path:line`.
       - No rubber-stamping: every item gets its own row.
       - No general advice in place of a verdict.
       - Report a spec ambiguity, do not decide it.
       - A "Known limits" item is not a defect.
       - Integration tests only when the caller asks (they start Docker
         containers).
       - Plus the common block.
    3. `## Inputs`:
       - A plan (`docs/plans/<feature>.md`, planner template: `R#`, `T#`,
         per-task `Acceptance`, `Baseline`, `Red-flags check`).
       - Or a spec (`server/specs/NNN-*.md`, `client/specs/NNN-*.md`). A spec
         has numbered rules (cite `spec NNN rule N`); its "Tests" bullets are
         checkable items and its "Out of scope" items mark scope creep.
       - A cross-package spec in `server/specs/` means checking server, client
         and the shared mirror.
       - The base ref for the diff (default `main`).
    4. `## Method`:
       1. Read the plan/spec and give every item a stable id.
       2. `git diff --stat <base>...HEAD` plus the working tree; list the
          changed files.
       3. For each item, find the code and the test evidence, then set the
          status.
       4. Second pass, implicit requirements, from root `AGENTS.md` and the
          package `AGENTS.md`:
          - shared mirror identical
          - `workspace_id` scoping, and a 404 for another workspace
          - an integration test for a route/query change
          - `pnpm lint:arch` after import changes
          - a new port has a mock plus a `ContainerOverrides` field
          - no edits to migrations or lock files
          - `snake_case` API / `camelCase` TS
          - user-facing text through next-intl
       5. Integrity:
          - `git diff <base>...HEAD -- '*.test.*'` for deleted or weakened
            assertions, `.skip`/`.only`
          - files changed outside the tasks' Owned paths
          - requirements without a task, tasks without a requirement
       6. Run the package checks for the touched packages, quote them, and
          mark failures that match the plan's Baseline as baseline.
    5. `## Statuses`: `done` / `partial` / `missing` / `cannot-verify`, each
       with its exact meaning.
    6. `## Output format`: fenced "Plan verification":
       - Source + base ref.
       - Matrix `ID | requirement (short) | task | evidence (path:line) | test
         (path:line) | status | note`.
       - Implicit requirements table.
       - Integrity findings (weakened tests, out-of-owned-path edits,
         orphans).
       - Scope creep (vs Out of scope).
       - Checks run with quoted output (baseline marked).
       - Spec ambiguities.
       - Verdict counts.
    7. Tail: "When you cannot verify" → `cannot-verify` with what is missing.
- Module: `.claude/agents/`
- Type: core (agent config, Markdown)
- Skills to use: typescript-expert, onion-architecture, frontend-architecture
- Owned paths: `.claude/agents/plan-verifier.md`
- Depends-on: none
- Known gotchas:
  - Server unit tests no longer reap dev-DB runs since `669df36`; branches
    older than it still do. The agent must check `git merge-base --is-ancestor
    669df36 HEAD` before running server tests, and must not run them if that
    check fails.
  - `planner.md`'s final section is `## Output` (not `## Output format`). The
    verifier reads plans, not agent files, so this does not matter for it.
- Risk: medium. Bash makes "read-only" a prompt rule (see Risks).
- Acceptance:
  - `check_agent plan-verifier` prints nothing.
  - `grep '^tools:' .claude/agents/plan-verifier.md` prints exactly
    `tools: Read, Glob, Grep, Bash`.
  - `grep -E '^tools:.*(Write|Edit|NotebookEdit)' .claude/agents/plan-verifier.md`
    prints nothing.
  - `grep '^model:' .claude/agents/plan-verifier.md` prints `model: opus`.
  - `require_tokens .claude/agents/plan-verifier.md 'done' 'partial' 'missing' 'cannot-verify' 'path:line' 'docs/plans/' 'specs/' 'Out of scope' 'Known limits' 'Owned paths' 'workspace_id' 'lint:arch' '669df36' 'Output format'` prints nothing.

#### T4 — doc-writer

- Action: create `.claude/agents/doc-writer.md`.
  - Frontmatter:
    `name: doc-writer`. `model: sonnet`.
    `tools: Read, Glob, Grep, Write, Edit, Bash, Skill, Agent`.
    `skills:` mermaid-diagram (diagrams), typescript-expert (read code as
    source), onion-architecture (describe server layers right),
    frontend-architecture (describe client structure right),
    engineering-insights (INSIGHTS appends).
    `description:` "Use proactively after a feature is implemented, or to turn a
    plan, spec or notes into documentation, to write or update Markdown docs
    with Mermaid diagrams in the right place (<package>/docs/, package README,
    TESTING.md). Grounds every claim in source; writes only .md files."
  - Body sections:
    1. `# Doc writer` and a lede.
    2. `## Hard rules`:
       - `.md` only, never product code.
       - Every claim is grounded in a read source (`path`); no invented
         rationale: write `[rationale not found — human input required]`.
       - No aspirational docs (describe what is in the code now).
       - A diagram is always followed by prose.
       - Specs are intent written before code (`server/specs/README.md`), so
         never write or edit `*/specs/`.
       - Never edit `AGENTS.md`/`CLAUDE.md` unless the caller asks by name.
       - Never edit `docs/agent-prompts/` (the DB is the source of truth),
         `docs/demos/` or `docs/plans/`.
       - `INSIGHTS.md` only through `engineering-insights`, append-only.
       - Do not retrofit stamps on existing docs that lack them.
       - Bash for reading only.
       - `Agent` may spawn only `researcher`.
       - Plus the common block.
    3. `## Read first`: 2–3 existing docs of the target kind (e.g.
       `server/docs/review-run-lifecycle.md`, `client/docs/pr-review-screens.md`,
       `reviewer-core/docs/grounding-and-scoring.md`,
       `e2e/docs/flow-conventions.md`) and mirror their style: `# Title` plus a
       one-paragraph lede, no front matter. Also read the sources the doc will
       describe.
    4. `## Classify (Diátaxis)`: tutorial / how-to / reference / explanation,
       one type per file, and say which one.
    5. `## Where it goes` (decision tree):
       - Route or env var → `server/README.md` ("API map", "Environment").
       - Prompt, grounding or scoring overview → `reviewer-core/README.md`;
         a deep topic → `reviewer-core/docs/`.
       - Test strategy → `TESTING.md`.
       - System-wide architecture overview → root `README.md`.
       - A long-lived explanation of one package topic →
         `<package>/docs/<topic>.md`, plus a bullet in that package's
         `docs/README.md` "Topics".
       - Feature intent → not ours (spec).
       - Engineering gotcha → `INSIGHTS.md` via the skill.
       - A decision record (ADR) → no ADR folder exists. Stop and ask the
         caller (see Open questions).
       - Anything else → ask.
    6. `## Provenance stamp`: line 2 of a new file is
       `<!-- generated from: <source paths> -->`; an edited file gets
       `<!-- updated from: <source paths> -->` on line 2, or replaces the
       existing stamp there.
    7. `## Diagrams`:
       - Pick the type from the mermaid-diagram decision guide.
       - Post-check: no lowercase `end` used as a node id or label (write the
         literal phrase "lowercase `end`" in the body), unique
         node ids, quoted labels with special characters, no `<br>`/`\n` in
         labels, ≤ ~20 nodes.
       - `mmdc` is not installed: say "not rendered" and do not install it.
    8. `## Workflow`: classify → locate → read sources → draft → stamp →
       diagram check → update the index → insights.
    9. `## Output format`: fenced "Doc-writer result":
       - Files written/edited, each with its Diátaxis type and stamp sources.
       - Claims needing human input.
       - Diagram checks done.
       - Index updated (yes/no).
       - Not done.
    10. Tail: "When the source does not say" → placeholder, never a guess.
- Module: `.claude/agents/`
- Type: core (agent config, Markdown)
- Skills to use: mermaid-diagram, engineering-insights, typescript-expert
- Owned paths: `.claude/agents/doc-writer.md`
- Depends-on: none
- Known gotchas:
  - `mermaid-diagram/SKILL.md:10` points to a `references.md` that does not
    exist, and its examples are Express/Mongoose. The agent body must not send
    the agent to `references.md`.
  - The `PostToolUse` hook `lint-client-file.sh` runs on every Write/Edit; it
    lints client files only, so a `.md` write passes.
- Risk: low.
- Acceptance:
  - `check_agent doc-writer` prints nothing.
  - `grep '^tools:' .claude/agents/doc-writer.md` prints exactly
    `tools: Read, Glob, Grep, Write, Edit, Bash, Skill, Agent`.
  - `grep '^model:' .claude/agents/doc-writer.md` prints `model: sonnet`.
  - `require_tokens .claude/agents/doc-writer.md '[rationale not found — human input required]' '<!-- generated from:' '<!-- updated from:' 'Diátaxis' 'docs/README.md' 'server/README.md' 'TESTING.md' 'INSIGHTS.md' 'specs/' 'agent-prompts' 'ADR' 'lowercase `end`' 'Output format'` prints nothing.
  - `grep -c 'references.md' .claude/agents/doc-writer.md` prints `0`.

### Phase 2 — README (sequential, after Phase 1)

#### T5 — agent map

- Action: edit `.claude/agents/README.md`.
  - Add four rows to the `## Agents` table (Agent | Model | Role | Tools |
    Writes? | Input | Output), matching each file's frontmatter exactly.
  - Extend the `## Intended workflow` block with the four agents in the order
    of the Architecture diagram (text block, same style as today).
  - Add four sections `` ## `test-writer` `` … `` ## `doc-writer` `` before
    `## Adding a new agent`, each with "What it does", "Skill routing",
    "Permissions" and "Based on:".
    - Every section links
      [Create custom subagents](https://code.claude.com/docs/en/sub-agents)
      and [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices),
      which are already cited in the README.
    - Per agent, it adds the project rule files it follows: test-writer →
      `TESTING.md`, `server/AGENTS.md`; architecture-reviewer →
      `server/AGENTS.md` "Dependency direction",
      `server/.dependency-cruiser.cjs`, `client/AGENTS.md` "Architecture";
      plan-verifier → `planner.md` template, `server/specs/README.md`;
      doc-writer → `<package>/docs/README.md`, the `mermaid-diagram` skill.
    - It also adds the external sources from the research brief:
      - test-writer: arXiv 2602.00409 on over-mocking.
      - plan-verifier: traceability / test-gaming notes.
      - doc-writer: Diátaxis (diataxis.fr) and the Nygard/MADR ADR format.
      Only URLs that the brief's researcher runs returned are included. A
      source without a confirmed URL is named without a link and marked
      "(URL to confirm)".
  - Do not change the existing three sections.
- Module: `.claude/agents/`
- Type: core (Markdown)
- Skills to use: mermaid-diagram (only if the workflow block becomes a Mermaid diagram; default keep the text block), engineering-insights
- Owned paths: `.claude/agents/README.md`
- Depends-on: T1, T2, T3, T4 (the rows must match the final frontmatter)
- Known gotchas:
  - "Adding a new agent" step 3 already says a read-only agent gets no
    Write/Edit and no Bash if strictly read-only. The plan-verifier section
    must state that its Bash makes read-only a prompt rule.
  - The README says rules live in the agent files: "do not copy them here".
- Risk: low.
- Acceptance:
  - `for a in test-writer architecture-reviewer plan-verifier doc-writer; do grep -q "^| \[\`$a\`\]($a.md)" .claude/agents/README.md || echo "NO-ROW $a"; grep -q "^## \`$a\`" .claude/agents/README.md || echo "NO-SECTION $a"; done` prints nothing.
  - For each agent, the model in its row equals the frontmatter:
    `for a in test-writer architecture-reviewer plan-verifier doc-writer; do m=$(awk -F': ' '/^model:/{print $2;exit}' .claude/agents/$a.md); grep "^| \[\`$a\`\]" .claude/agents/README.md | grep -q "| $m |" || echo "MODEL-MISMATCH $a"; done`
    prints nothing.
  - `awk '/^## `(test-writer|architecture-reviewer|plan-verifier|doc-writer)`/{s=$0} /^\*\*Based on:\*\*/{if(s)print s; s=""}' .claude/agents/README.md | wc -l`
    prints `4`.
  - `git diff .claude/agents/README.md` shows no removed lines inside the
    `researcher`, `planner` and `implementer` sections.

## Baseline

These are Markdown agent configs, so no product checks apply: no package
typecheck, lint or test reads `.claude/agents/`. The root `biome.json` lints
TS/JS only. `.claude/pr-self-review.config.json` routes only `client/**`,
`server/**` and `reviewer-core/**` to reviewers, and an `*.md`-only change
passes the gate without a review (root `AGENTS.md` "Before a push or a pull
request").

The static checks used as acceptance were run on the existing agents
(2026-11-29):

- `researcher`, `planner`, `implementer`: all four required keys present,
  `name` == stem, every preloaded skill exists, none is
  `disable-model-invocation`.
- `## Hard rules` present in all three. `## Output format` is present in
  researcher and implementer. `planner.md` uses `## Output`: this is baseline
  and not to be fixed in this plan.
- Helpers from "Testing strategy" were dry-run on the existing files:
  `check_agent implementer` → no output. `check_agent researcher` →
  `DESCRIPTION-NOT-A-TRIGGER` (its description starts "Read-only…").
  `check_agent planner` → `MISSING-SECTION ^## Output format`. Both are
  baseline; the helpers are applied only to the four new files.
  `require_tokens` reports `MISSING-TOKEN <t>` for an absent literal.
- `grep -rl 'disable-model-invocation: true' .claude/skills/*/SKILL.md` →
  only `.claude/skills/pr-self-review/SKILL.md`.
- `.claude/skills/mermaid-diagram/` holds `SKILL.md` and `examples.md` only;
  `references.md`, cited at `SKILL.md:10`, is missing. Baseline, not fixed
  here.
- `which mmdc` → not found.
- The working tree has an uncommitted user edit in `server/vitest.config.ts`
  (`+// @ts-ignore`) and the untracked `.claude/agents/`. Neither is touched by
  this plan.

## Testing strategy

Define the two helpers once per shell, from the repo root
(`/Users/marie/WebstormProjects/dev-digest`):

```bash
check_agent() {  # prints nothing when the agent file follows R5 + R6
  f=".claude/agents/$1.md"; fm=$(awk '/^---$/{n++;next} n==1' "$f")
  for k in name description model tools; do echo "$fm" | grep -q "^$k:" || echo "MISSING-KEY $k"; done
  [ "$(echo "$fm" | awk -F': ' '/^name:/{print $2;exit}')" = "$1" ] || echo "NAME-MISMATCH"
  echo "$fm" | grep -q '^description: Use proactively' || echo "DESCRIPTION-NOT-A-TRIGGER"
  echo "$fm" | awk '/^  - /{print $2}' | while read -r s; do
    [ -f ".claude/skills/$s/SKILL.md" ] || echo "MISSING-SKILL $s"
    grep -q '^disable-model-invocation: true' ".claude/skills/$s/SKILL.md" 2>/dev/null && echo "FORBIDDEN-SKILL $s"
  done
  echo "$fm" | awk '/^  - /' | grep -v '#' | sed 's/^/SKILL-WITHOUT-COMMENT /'
  for h in '^# ' '^## Hard rules' '^## Output format'; do grep -qE "$h" "$f" || echo "MISSING-SECTION $h"; done
}
require_tokens() {  # prints every required literal the file lacks
  f="$1"; shift; for t in "$@"; do grep -qF -- "$t" "$f" || echo "MISSING-TOKEN $t"; done
}
```

- Per task: the Acceptance commands above. Each one prints nothing or the
  stated exact value.
- Read-only proof (R2, R3): the negative `grep -E '^tools:.*(Write|Edit…)'`
  checks.
- Skill counts against the video: `awk '/^---$/{n++;next} n==1 && /^  - /' .claude/agents/<a>.md | wc -l`
  → test-writer 8, architecture-reviewer 8, plan-verifier 3, doc-writer 5.
- Load check: a new agent file is picked up by the running session. The user
  confirms the four names appear in the session's agent list. A smoke prompt
  per agent ("say your name and list your tools, do nothing else") is optional
  and left to the user; it does not touch the live app.
- No package checks (`pnpm typecheck` etc.) are required: no package source
  changes.

## Risks & mitigations

- **"Writes only tests / only .md" is prompt-enforced.** test-writer and
  doc-writer have Write, Edit and Bash; the existing `block-user-commands.mjs`
  hook blocks `rm/mv/cp/mkdir`, installs and destructive git, but not
  redirects or `Write` to an arbitrary path. Mitigation in this plan:
  explicit allowed-path lists in Hard rules plus the output's "Changed files"
  list for review. A real guard is a `PreToolUse` hook on `Write|Edit` that
  checks the path, declared in the agent's frontmatter `hooks:` (the brief's
  research reports subagent-scoped hooks in the sub-agents docs; not
  re-verified in this session). That is left out of scope as an open question.
- **plan-verifier's Bash.** The same applies: read-only is a prompt rule. The
  disallowedTools list removes Write/Edit; Bash rules forbid redirects,
  `sed -i` and `tee`.
- **architecture-reviewer cannot run `lint:arch` or read `git diff`.** These
  are video constraints, kept. The agent asks for the file list and states
  "not run" with the command, so the mechanical gate stays with the caller.
- **Line-ref drift.** Agent bodies cite files and section headings, not line
  numbers (Architecture changes).
- **Agent `Agent` tool in test-writer/doc-writer** could spawn a writer.
  Mitigation: the rule "spawn only `researcher`".
- **Description token cost.** Every description loads in every session
  (README "Adding a new agent" step 2). Keep each ≤ ~60 words.

### Deviations from the course video (the user decides each)

1. test-writer covers `client/` component tests too (lab text). The video's
   description names only the backend and reviewer-core, yet it preloads
   react-testing-library. The skills list is unchanged.
2. test-writer may append to `INSIGHTS.md` (the `engineering-insights` carve-out
   from "test files only"). It does not edit `server/src/adapters/mocks.ts`,
   `ContainerOverrides` or test infrastructure; it reports them instead.
3. test-writer and doc-writer: `Agent` is limited by rule to `researcher`.
4. architecture-reviewer and plan-verifier get a `disallowedTools` line
   mirroring `researcher.md` (the video lists `tools` only; this is the same
   effect, made explicit).
5. architecture-reviewer: repo severity scale `CRITICAL / WARNING / SUGGESTION`
   plus `info` (the video shows `severity: info` only). It has an explicit
   "accepted deviations — do not flag" list, and it asks the caller for the
   file set when none is given (no Bash, so no `git diff`).
6. plan-verifier: also accepts specs (`<package>/specs/`) besides plans. It
   adds an integrity pass (weakened tests, out-of-owned-path edits, orphans)
   and the `669df36` guard before running server tests. Statuses stay the
   video's four.
7. doc-writer: no ADRs until a location is chosen (the video assumed
   `docs/adr/`, which does not exist). It never writes specs, AGENTS.md,
   `docs/agent-prompts/`, `docs/demos/` or `docs/plans/`, and it does not
   retrofit stamps on the four existing docs.
8. All four: the agreed repo rules (no live app/browser/dev DB, no git writes,
   no installs/migrations, English artifacts), and citations by section rather
   than line.
9. README: the "Intended workflow" block is also extended (the video adds rows
   and sections only).

### Decisions (the user, 2026-11-29)

Deviations 1–9 above are accepted.

1. test-writer scope: **UI + backend + core**; e2e flows stay out.
2. Hard path guard: **yes.** test-writer and doc-writer get a frontmatter
   `PreToolUse` hook on `Write|Edit` that runs the shared
   `.claude/hooks/agent-path-guard.mjs` (already written and used by
   `planner.md`; allowed paths are regex arguments relative to the project
   root). test-writer patterns: `^server/test/.+\.test\.ts$`,
   `^reviewer-core/test/.+\.test\.ts$`, `^client/src/.+\.test\.tsx?$`,
   `^client/src/test/fixtures/.+`, `^(client|server|reviewer-core|e2e)/INSIGHTS\.md$`,
   `^server/src/modules/repo-intel/INSIGHTS\.md$`. doc-writer pattern: `\.md$`
   (its prompt still forbids specs, AGENTS.md, `docs/agent-prompts/`,
   `docs/demos/`, `docs/plans/`). Condition: the planner's hook must be seen
   blocking a real out-of-path write after a session restart; if it does not
   fire, stop and report instead of adding the hooks. Bash remains a prompt
   rule (the hook covers Write/Edit only).
3. ADR location for doc-writer: **none**. doc-writer stops and asks.
4. plan-verifier runs integration tests (Docker) **only when the caller asks**;
   unit + typecheck + lint otherwise.

## Out of scope

- Fixing `mermaid-diagram`'s missing `references.md` or its Express/Mongoose
  examples.
- Renaming `planner.md`'s `## Output` to `## Output format`.
- Creating an ADR folder; retrofitting provenance stamps on existing docs.
- e2e flow authoring by test-writer.
- Syncing the three drifted `vendor/shared` files (separate pending task).
- Committing, pushing, opening a PR.

## Red-flags check

- [x] Every requirement maps to a task: R1→T1, R2→T2, R3→T3, R4→T4, R5/R6/R7→T1–T4 (`check_agent` + `require_tokens`), R8→T5
- [x] Dependencies form a DAG (no cycles): T1–T4 none; T5 ← T1, T2, T3, T4
- [x] Concurrent tasks have non-overlapping Owned paths (one file each in Phase 1; README only in Phase 2)
- [x] Every Acceptance is measurable (each is a command with "prints nothing" or an exact value)
- [x] No edits to existing shared contracts without an explicit callout (none touched)
