# DevDigest

Local-first AI pull-request review. Five standalone packages, no workspace.

## Stack
Node >=22 · TypeScript 5.7 · Zod 3 · Vitest 2
- server: Fastify 5 · Drizzle ORM 0.38 · Postgres 16 + pgvector
- client: Next.js 15 (App Router) · React 19 · TanStack Query 5 · Tailwind 4

## Where things live
| Path | What | Package manager |
|---|---|---|
| `server/` | API, DB schema, adapters, feature modules | pnpm |
| `server/src/modules/repo-intel/` | codebase indexer | (server) |
| `client/` | web app | pnpm |
| `reviewer-core/` | pure review engine: diff -> prompt -> LLM -> findings | npm |
| `e2e/` | browser flows | npm |
| `mcp-server/` | stdio MCP server: 5 `devdigest_*` tools over the API | pnpm |

Each of these has its own `AGENTS.md` with the conventions for that module.

`AGENTS.md` is the source of the agent instructions, for every coding agent.
The `CLAUDE.md` next to it is a symlink to it, so Claude Code reads the same
text. Change the instructions in `AGENTS.md`.

## Commands
- Whole stack: `./scripts/dev.sh` (`--db-only` for Postgres + migrate + seed)
- There is no root `package.json`. Run package commands inside the package.

## Verify a change
Run the checks of every package you touched, inside that package. A change is
not done until they pass; quote the output, do not summarise it.

| Package | Type check | Lint | Tests |
|---|---|---|---|
| `client/` | `pnpm typecheck` | `pnpm lint` | `pnpm test` |
| `server/` | `pnpm typecheck` | `pnpm lint` | `pnpm exec vitest run --exclude '**/*.it.test.ts'` (unit) · `pnpm exec vitest run .it.test` (integration, needs Docker) |
| `reviewer-core/` | `npm run typecheck` | `npm run lint` | `npm test` |
| `e2e/` | `npm run typecheck` | `npm run lint` | `npm run e2e:hermetic` |
| `mcp-server/` | `pnpm typecheck` | `pnpm lint` | manual: `pnpm inspect` (MCP Inspector) |

- Lint is Biome (`biome.json` at the repo root, one config for all packages;
  linter only, formatting is not Biome's job here). `lint` fails on errors.
  Warnings are the known baseline of the starter code: do not add to them.
- Never run `biome lint --write` over a package: it rewrites hundreds of
  starter files. Fix the lines you touched by hand.
- Silence a rule only on one line, with
  `// biome-ignore lint/<group>/<rule>: <reason>`. Do not add a file to the
  `overrides` list in `biome.json` to make new code pass; that list is the
  baseline of starter files and should only shrink.

- A change in `reviewer-core/` or in `server/src/vendor/shared` also needs
  `pnpm typecheck` in `server/` and, for the shared contracts, in `client/`.
- A change to a route or a query needs the integration tests, not only the
  unit tests.
- A UI change is also checked in the running app; reload the tab first.

## UI check
A change in `client/src/**`, or in a route the UI calls, is tried in the running
app by the main session after `pr-self-review` passes and before any video.
- Reload the page first. Walk every state the change adds that can be reached:
  the normal path, cancel, disabled, empty and error states. Read the console
  and the failed network requests too.
- Opening, reading, filtering and cancelling need no approval. A step that
  saves, deletes, syncs, starts a run or calls a model needs the user's yes for
  that step, unless the user asked to test that feature.
- Report each state as seen or not checked, with the reason. A state that cannot
  be reached safely stays with the tests and is named as such.

## Before a push or a pull request
- The order is fixed. The video comes last because it shows a finished feature:
  1. the code and the checks above;
  2. `pr-self-review`: fix what it finds and run it again until it passes;
  3. the UI check; a defect goes back to step 1;
  4. the user reviews the diff; a requested change goes back to step 1;
  5. `demo-video` records the finished feature; commit its scenario
     (`docs/demos/<branch>.md`). The verdict stays valid: the gate leaves that one
     file out of its fingerprint;
  6. push and open the pull request.

  Never record a feature to find out whether it works. If the code changes after
  the recording, record the affected video again.
- Run the `pr-self-review` skill yourself before a push or a pull request, and
  whenever the user asks for a code review ("code review", "код ревью",
  `/pr-self-review`); do not ask the user to type it. It runs the checks above, sends the changed `client/` files to the frontend
  skills and the changed `server/` and `reviewer-core/` files to the backend
  skills, and records a verdict for that exact content.
- A hook in `.claude/settings.json` (`scripts/check-gate.sh` of the skill) blocks `git push`, `gh pr create` and
  `gh pr merge` until that verdict is a pass. One critical finding blocks. A
  change that touches only `*.md` files passes without a review.
- The same hook blocks a branch that changes `client/src/**` (`demo.requiredFor` in
  `.claude/pr-self-review.config.json`) until its `docs/demos/<branch>.md`, as committed in
  HEAD, has every video recorded. A change that touches only test files (`demo.exceptFor`)
  needs no video. Record it with the `demo-video` skill at step 5 of the order above:
  the video and the screenshots are the evidence the user checks with the diff.
- The PR description includes the "Cost of this PR" section. After the user starts the
  DevDigest review of the PR,
  `node .claude/skills/pr-self-review/scripts/pr-cost.mjs --pr <n> --wait 20 --fill`
  waits for its runs and writes the section into the description.
- Which folder goes to which reviewer, which files are skipped, and which
  folders must stay identical copies is in `.claude/pr-self-review.config.json`.
  Change that file when a package is added; do not work around the gate.
- When the gate blocks, tell the user. The escape hatch
  (`PR_SELF_REVIEW_OVERRIDE=<reason>` or `--no-verify`) is the user's decision:
  never add it to a command yourself.

## Naming
- Branches: `<type>/<slug>` (`feat/severity-counters`). Commits:
  `<type>: <description>`; types `feat`, `fix`, `refactor`, `docs`, `test`,
  `chore`, `perf`, `ci`.
- Specs: `YYYY-MM-DD-<kebab-feature-name>.md`, Spec ID
  `SPEC-YYYY-MM-DD-<kebab-feature-name>`, written by the `spec-creator` agent; older specs keep their `NNN-short-name.md`
  names. Plans: `docs/plans/<feature>.md`, written by the
  `implementation-planner` agent and implemented with
  `/run-plan plan:<plan>` in a fresh session (`.claude/skills/run-plan/`). E2E flows: `NN-name.flow.json`.
- Tests sit in the package's own suite: `Name.test.tsx` next to the component
  (client), `test/<name>.test.ts` (server), and `*.it.test.ts` for any test
  that needs the database.
- API JSON fields and database columns are `snake_case` (`cost_usd`,
  `active_runs`); TypeScript identifiers and Drizzle fields are `camelCase`.
- A Zod schema and its inferred type share one `PascalCase` name
  (`Severity`, `PrMeta`).
- Name a value after what it holds: a list of reviews is `reviews`, not `runs`.
- Package-specific naming is in each package's `AGENTS.md`.

## Gotchas
- The server imports `reviewer-core` source through a tsconfig alias. A change
  there must pass `pnpm typecheck` in `server/` too.
- `@devdigest/shared` exists twice. `server/src/vendor/shared` is the source of
  truth; mirror every change into `client/src/vendor/shared`.
- Migrations never run on boot: `cd server && pnpm db:migrate`.
- The DB schema holds tables for future milestones. Empty tables are intended.

## Do not touch
- Existing files in `server/src/db/migrations/` (add new ones with `pnpm db:generate`)
- `server/clones/` (runtime data) and any `.env` file
- Lock files: `client/pnpm-lock.yaml`, `server/pnpm-lock.yaml`,
  `mcp-server/pnpm-lock.yaml`, `reviewer-core/package-lock.json`, `e2e/package-lock.json`, `skills-lock.json`.
  Never edit them by hand. They change only as the result of an install
  command, and installs are run by the user, not by the agent.
- The running app (`:3000`, `:3001`) and its development database. Verify a
  change with the package checks, or with the e2e suite (its own database);
  never by clicking Remove, Delete, Save or Run in the live app, and never with
  SQL against the dev database. Browser automation accepts a `window.confirm`
  on its own, so a "click, then cancel" check deletes the data (a seeded repo
  and its reviews were lost this way). Two exceptions, for the main session only:
  the "UI check" above, and the `demo-video` skill with its data-changing steps
  marked and approved by the user first. A subagent never opens the running app;
  its brief repeats this rule.

## Deleting files
- Scratch files (backups, copies of old code, probes) go into a folder from
  `mktemp -d`, never into the repository or a sibling worktree, so nothing is
  left to delete. Do not use `sed -i.bak`. A subagent brief repeats this rule.
- A scratch file that still landed in the project is deleted by the agent that
  made it, before its report, in the form below. Do not hand it to the user.
- You may delete a file or folder that git neither tracks nor ignores when
  this session created it by mistake, or the user named it: a stray
  screenshot, a scratch file, a duplicate. Use a lone plain
  `rm [-r|-f|-rf] <path>` from the project root, then name every deleted path in
  your report; an untracked file cannot be restored from git.
- Everything else stays with the user: tracked files, ignored files (`.env`,
  `node_modules`, local data), files you did not create and the user did not
  name, and anything outside the project. The guard
  (`.claude/hooks/block-user-commands.mjs`) refuses those.

## Read when
- Read `README.md` when you need the end-to-end review flow.
- Read `server/README.md` when you add or change a route or an env variable.
- Read `reviewer-core/README.md` when you touch the prompt, grounding or scoring.
- Read `TESTING.md` before you add or move a test.
- Read `<module>/specs/` before you implement or change a feature in that module.
  A feature that spans modules is specified in the top-level `specs/`.
- Read `<module>/INSIGHTS.md` before you start any work in that module. Before
  the session ends, append what you learned that the code does not show and that
  the file does not already hold (skill `engineering-insights`). Never rewrite
  entries.

## Homework pull requests
- Homework is submitted as a pull request in my fork: `gh pr create --repo MarinaKam/dev-digest --base main`.
- Write the description by filling in every section of `.github/pull_request_template.md`. Do not replace the template with free text.
- Paste the homework checklist from the course materials; if I have not given it to you, ask me for it.
- "Not done / known limits" must list every open item from your final report.
- Record the screencast and the screenshots yourself with the `demo-video` skill after
  `pr-self-review` passes and the UI check is done (the order in "Before a push or a
  pull request"; the gate requires the video for `client/src/**` changes). After
  `gh pr create`, attach them yourself (demo-video, "Attach to the pull request"): the
  video link first in "Screenshots / Demo", on its own line, above any image. Ask me only
  when the chrome_devtools browser is signed out of GitHub or the MCP is off.
- After I start the DevDigest review of the PR, fill "Cost of this PR" with
  `pr-cost.mjs --pr <n> --wait 20 --fill`, then report its findings without fixing them.
- Before ticking a criterion about the agent setup (`AGENTS.md`, `CLAUDE.md`,
  `INSIGHTS.md`, `docs/`, `specs/`), open the files and check their content
  against the lesson's requirements. That the file exists is not the criterion.
