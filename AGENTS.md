# DevDigest

Local-first AI pull-request review. Seven standalone packages, no workspace.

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
| `evals/` | evals of the agent setup: skills, agents, workflow | pnpm |
| `agent-runner/` | CI runner | pnpm |

Each of these except `evals/` and `agent-runner/` has its own `AGENTS.md` with the conventions for that
module; for `evals/` read its `README.md`, and for `agent-runner/` read its `CLAUDE.md`.

`AGENTS.md` is the source of the agent instructions, for every coding agent.
The `CLAUDE.md` next to it is a symlink to it, so Claude Code reads the same
text. Change the instructions in `AGENTS.md`.

## Commands
- Whole stack: `./scripts/dev.sh` (`--db-only` for Postgres + migrate + seed)
- There is no root `package.json`. Run package commands inside the package.

### Eval commands
Run the first group in `evals/`, the last two rows in `server/`.

| Command | What it does | Cost |
|---|---|---|
| `pnpm eval:quality` | structure, frontmatter and links of every `SKILL.md` | free |
| `pnpm exec vitest run src --reporter=default` | unit tests of the eval engine | free |
| `pnpm eval:log` · `pnpm eval:log --check` · `pnpm eval:log --stale` | write the log of the last run to `evals/logs/` · check the logs · list the artifacts without a fresh log | free |
| `pnpm exec vitest run skills/<name>/<name>.eval.ts` | evals of one skill | model sessions |
| `pnpm exec vitest run agents/<name>/<name>.eval.ts` | evals of one agent | model sessions |
| `pnpm eval:workflow` | does this file route to the right docs, skills and subagents | 6 model sessions |
| `pnpm eval:repeat <path> -n 5 --label <label>`, then `pnpm eval:delta <label> <label>` | a series of one eval, then the difference of two series | model sessions × n |
| `pnpm eval` · `pnpm eval:skills` · `pnpm eval:agents` · `pnpm eval:benchmark` | everything · all skills · all agents · with and without the artifact | model sessions, many |
| `pnpm verify:l06` (`server/`) | the Eval Pipeline of the app: scoring, snapshot, contracts, curated cases, routes | free |
| `pnpm eval:load-cases --agent "Security Reviewer"` (`server/`) | adds the curated cases to the development database; the user runs it | free |

### Which eval run a change needs
Find the changed path, run that row on the finished version, before the push.

| Changed | Run | Who starts it |
|---|---|---|
| `.claude/skills/<name>/**` or `evals/skills/<name>/**` | `pnpm eval:quality`; then the evals of that skill when `evals/skills/<name>/` exists | the agent, without asking |
| `.claude/agents/<name>.md` or `evals/agents/<name>/**` | the evals of that agent when `evals/agents/<name>/` exists; `pnpm eval:workflow` when its `description` or its name changed | the agent; the workflow run needs the user's yes |
| `AGENTS.md` / `CLAUDE.md` in the root, `evals/workflow/**` | `pnpm eval:workflow` | the user's yes |
| `evals/src/**` | `pnpm typecheck` and the engine unit tests | the agent |
| The system prompt, model or linked skills of a reviewer agent in the app (`docs/agent-prompts/**`) | "Run all evals" on the Evals tab of that agent, before and after, then Compare | the user's yes, it costs money |
| `server/src/modules/eval/**`, the eval contracts | `pnpm verify:l06` | the agent |

- A skill or an agent without a folder in `evals/` has no eval: say so in the report
  instead of running another one.
- A model session uses the Claude subscription, or bills tokens with
  `EVAL_BACKEND=openrouter`. Where the table says "the user's yes", ask first and name
  the number of sessions. The same holds for every `vitest run` without the `src`
  filter, a series, a benchmark and the whole suite.
- "Without asking" is an exception the user approved: the main session runs the evals of
  only the changed artifact, once, on the subscription. Then it writes the log with
  `pnpm eval:log`, commits `evals/logs/` and reports the numbers, a failed case too. It
  does not repeat a run to get a better number.
- With a fresh log the pull request costs nothing. Without one `.github/workflows/evals.yml`
  runs the changed evals itself through OpenRouter and costs money on every push. The
  workflow evals run on GitHub only by hand.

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
| `evals/` | `pnpm typecheck` | none | `pnpm exec vitest run src --reporter=default` (free unit tests; the flag keeps them out of `results/`) |
| `agent-runner/` | `pnpm typecheck` | none | `pnpm test` |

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
- A change to a skill, an agent, this file or a product prompt also needs its eval run:
  "Which eval run a change needs" above.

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
- An approved `/run-plan` run in a sibling worktree does not wait for step 4: the
  user approved the spec and the plan before it and reviews the diff in the pull
  request. It goes from step 1 to step 2 to step 6 on its own. The gate and the
  video requirement hold as for any branch. There is no isolated app for the UI
  check or the video, and the run never uses the user's `:3000`/`:3001` or the
  development database for them. So a branch that needs a video stops after step 2,
  committed and not pushed; on another branch the pull request names the UI check
  as not done when the change reaches a route the UI calls.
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
- A second hook, `.claude/hooks/push-test-gate.mjs`, runs the server unit tests before a `git push` and denies it while one fails; it has no override, and the user's own terminal is not bound by it.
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
  `/run-plan plan:<plan>` in a fresh session started in a sibling worktree (`.claude/skills/run-plan/`). E2E flows: `NN-name.flow.json`.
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
- `server/clones/` (runtime data) and any `.env` file. Never open, print, grep or
  edit an env file, in any checkout. The only thing allowed is the blind copy in
  "Sibling worktrees".
- Lock files: `client/pnpm-lock.yaml`, `server/pnpm-lock.yaml`,
  `mcp-server/pnpm-lock.yaml`, `evals/pnpm-lock.yaml`, `agent-runner/pnpm-lock.yaml`, `reviewer-core/package-lock.json`, `e2e/package-lock.json`, `skills-lock.json`.
  Never edit them by hand. They change only as the result of an install that adds,
  updates or removes a package, and the user runs those. The agent runs only the
  locked install in "Sibling worktrees", which changes no lock file.
- The running app (`:3000`, `:3001`) and its development database. Verify a
  change with the package checks, or with the e2e suite (its own database);
  never by clicking Remove, Delete, Save or Run in the live app, and never with
  SQL against the dev database. Browser automation accepts a `window.confirm`
  on its own, so a "click, then cancel" check deletes the data (a seeded repo
  and its reviews were lost this way). Two exceptions, for the main session only:
  the "UI check" above, and the `demo-video` skill with its data-changing steps
  marked and approved by the user first. A subagent never opens the running app;
  its brief repeats this rule.

## Sibling worktrees
The agent prepares and removes a sibling worktree `../<repo>-<track>` itself. The
guard (`.claude/hooks/block-user-commands.mjs`) accepts only these forms, with no
other flag, quote or extra segment, and never for the main checkout:
- Locked install, one package per command: `cd <package folder> && <install>`, or
  `<install>` alone when the shell is in that folder. `<install>` is
  `pnpm install --frozen-lockfile` in `client`, `server`, `mcp-server` and `evals`, and
  `npm ci` in `reviewer-core` and `e2e`. npm has no frozen flag: `npm ci` is the
  equivalent, it fails when `package.json` and the lock file disagree and never
  writes the lock file.
- Only approved dependencies: the guard allows the install only while the package's
  `package.json`, lock file and npm/pnpm config are the ones at the merge base with
  `origin/main`. After an install check that `git status --short` shows no lock file.
  A dependency change stops the run and goes to the user.
- Env copy, only when a tool named in the plan needs an API key:
  `cp -n <main checkout>/server/.env <worktree>/server/.env`, and the same for
  `client/.env`. Never the root `.env`.
- An env file never reaches git. The guard refuses `git add --force`, an env file
  named in `git add`, and `git add`, `git commit` and `git push` while the
  repository holds an env file other than `.env.example` or would take one. For
  `git commit` and `git push` use a plain path in `cd` or `git -C`, so the guard
  can tell the repository.
- The copied `server/.env` points at the development database and at the ports of
  the running app. In the worktree never start the server, run `scripts/dev.sh`,
  migrate or seed; only the tool that needs the key loads the file. The tests keep
  their own database (`server/test/setup/test-database-url.ts`).
- Removal after the merge, from the main checkout:
  `git worktree remove ../<repo>-<track>`. The guard refuses it while the branch is
  not merged, or while the worktree holds an ignored file that is neither
  rebuildable output nor an unchanged env copy.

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
- Read `<module>/INSIGHTS.md` before you start any work in that module, and first of all when
  something there behaves in a way you did not expect: known gotchas are recorded in it.

## Insights
- When the user reports a discovery or asks to keep one, invoke the skill
  `engineering-insights` first, before you explore any code.
- Run the same skill yourself before the pull request of every code change: append what
  you learned that the code does not show and that the file does not already hold. Never
  rewrite entries, and never ask the user whether to record. With nothing to relearn,
  write nothing.
- A hook (`.claude/hooks/insights-reminder.mjs`) reminds you after a commit that changed
  a module's code while the branch has no new entry in its `INSIGHTS.md`.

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
