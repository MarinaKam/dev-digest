# Project Context — Implementation Plan

## Overview
The user sees every markdown document of the active repository that lives under
the configured context globs on a new Project Context page (list, filter,
preview, edit-and-save into DevDigest's local clone), attaches documents in a
chosen order to an agent (Context tab) and to a skill (Context tab), sees token
estimates and a 4K soft-cap warning, and every review run reads the attached
documents fresh from the clone's working tree and sends their full text under
`## Project context` as path-labelled untrusted blocks, with `specs_read`,
`specs_tokens` and `specs_missing` in the trace and a "Project context —
attached specs (untrusted)" block in the run drawer.

Spec: `specs/2026-12-06-project-context.md` (SPEC-2026-12-06-project-context,
approved by the user per the orchestrating session; the file still says
`Status: draft`, see Risks R-1).

## Execution mode
multi-agent — chosen by the planner — 14 tasks over three packages
(`server/`, `reviewer-core/`, `client/`); four tasks start at once in Phase 1,
five in Phase 2, five in Phase 3, with non-overlapping Owned paths and one owner
per hotspot file. Single-agent stays possible: run the phases in order.

### Rules every implementer brief repeats
- No live app: never open `localhost:3000` / `localhost:3001`, never run SQL,
  seeds or migrations against the development database, never click Remove,
  Delete, Save or Run in the running app. Verification is the package checks
  and the test suites below. UI checks in the running app happen later, only
  through the `demo-video` skill, with every data-changing step approved by the
  user first.
- No `isolation: "worktree"` and no remote isolation: all implementers share
  the branch `feat/l05-lab`; Owned paths keep them apart. No git writes.
- Installs, `pnpm db:generate`, `pnpm db:migrate` and deleting tracked files
  are the user's: report them under "Commands for the user".
- Never edit lock files, existing files in `server/src/db/migrations/`, or any
  `.env` file.

## Decisions
The spec has no open questions; D1–D12 are the user's and are not reopened.
Technical choices made here (defaults; the caller asked for the plan directly):

- Q1: Which status code for a path-rule failure? → `400` from a new
  `BadRequestError` (`server/src/platform/errors.ts`), thrown by the services,
  because the app's Zod validation handler answers `422`
  (`server/src/app.ts:115-146`). Route schemas therefore check only the shape
  (`paths: string[]`, `path: string`, `content: string`); every rule of AC-15 /
  AC-33 / AC-34 (characters, glob, `..`, cap, duplicates, NUL) is checked in
  the service. A malformed body (not an array) stays `422`, as everywhere else.
- Q2: What does `prompt_assembly.specs` hold? → the section body without the
  `## Project context` heading, exactly as `assemblePrompt` stores it today
  (`reviewer-core/src/prompt.ts:274`); the spec calls it "the exact
  `## Project context` section body". `specs_tokens` counts that same string.
- Q3: "N of M attached" — N is the length of the stored list (including
  "not found" rows, AC-13), M the number of listed documents. Default taken.
- REC1 (storage of the attachment lists): one ordered column per parent row,
  `agents.context_paths text[] NOT NULL DEFAULT '{}'` and
  `skills.context_paths text[] NOT NULL DEFAULT '{}'`, instead of two link
  tables. The spec asks only for an ordered list of paths per agent and per
  skill, no document text, outside versions, no version bump (AC-12, AC-30,
  D10). Checked against the code that a new column stays out of versioning:
  - `agent_versions` is written only by `snapshotVersion`, which copies an
    explicit field list (`provider`, `model`, `system_prompt`, `output_schema`,
    `strategy`, `ci_fail_on`, `repo_intel`, `skills`), never the whole row
    (`server/src/modules/agents/repository.ts:168-187`);
  - the agent version bump is decided by `isConfigChange`, which compares
    named fields only (`server/src/modules/agents/helpers.ts:61-80`), and
    `updateWithVersion` sets only the fields present in the patch
    (`agents/repository.ts:144-160`); `UpdateAgent` does not get the new field;
  - `skill_versions` stores only `body` and `note`
    (`server/src/modules/skills/repository.ts:57-59`, `:89-91`), and the skill
    update sets `{ ...patch, version }` from a `SkillPatch`
    (`skills/repository.ts:83-86`, `skills/types.ts:48`) that does not get the
    field;
  - the agent and skill DTO mappers list their fields explicitly, so the column
    does not leak into the `Agent` / `Skill` responses.
  Why the column over link tables: the whole list is replaced on every save
  (EC-13), so one `UPDATE … SET context_paths = $1 WHERE id = $2 AND workspace_id = $3`
  is atomic by itself — no delete-then-insert transaction, no row lock and no
  primary-key race of the kind `setSkills` has to guard
  (`agents/repository.ts:284-303`); the array keeps the order natively (no
  `order` column); the list is deleted with its row (EC-12); 30 short paths per
  row is small. The new setter is its own repository method and never calls
  `updateWithVersion` or `update(…, newVersion)`. Each column is written only
  by its owner module (`agents`, `skills`, as `server/AGENTS.md` assigns the
  tables); `project-context` and `reviews` only read it (the `used_by_agents`
  read model, the run-time list). The trade-off accepted: `select()` of an
  agent or skill row now carries the array; the explicit mappers ignore it.
  → adopted (T5, T6, T7, T8, T9).
- REC2: No glob dependency. The server has no glob library in `package.json`
  and Node 22's `path.matchesGlob` is experimental, so a small pure matcher
  supporting `**`, `*`, `?` and `{a,b}` is written in
  `server/src/modules/_shared/context-paths.ts`; any other glob syntax and any
  glob not ending in `.md` is refused at boot. → adopted (T2).
- REC3: An in-memory token cache in the project-context service keyed by
  clone path + repo-relative path + size + mtime, so a listing of 2,000
  documents meets NFR-1 after the first load. → adopted (T8).
- REC4: `reviewer-core` exports `renderProjectContext(specs)`, used by
  `assemblePrompt` and by the server before the model call, so the run-log
  token figure (AC-23) and `specs_tokens` (AC-25) are counted on the same text
  the prompt holds (same pattern as `renderSkillBlock` + `logSkills`,
  `server/src/modules/reviews/run-executor.ts:543`). → adopted (T4, T9).
- REC5: Promote `MarkdownBody` from the skills route to
  `client/src/components/markdown-body/` (second and third consumer: the
  Project Context page and the preview drawer) and restrict link `href`s to
  `http:`/`https:` as the spec's Untrusted inputs table requires. The old
  folder becomes unused; deleting it is a tracked-file delete for the user.
  → adopted (T10).

## AC coverage
| AC | Tasks | Test that proves it |
|---|---|---|
| AC-1 | T2, T3, T8 | `server/test/project-context.it.test.ts` "lists every matching .md in path order" |
| AC-2 | T2, T3, T8 | `server/test/clone-docs.test.ts` "skips symlinks, excluded folders and unsafe names"; `project-context.it.test.ts` fixture with `docs/link.md -> ../../.env`, `node_modules/x/docs/a.md`, `docs/a"b.md` |
| AC-3 | T1, T2, T8 | `server/test/context-paths.test.ts` "kind is the nearest specs/docs/insights folder, docs for custom globs"; `project-context.it.test.ts` fields `path`, `kind`, `size_bytes`, `tokens` |
| AC-4 | T8 | `project-context.it.test.ts` "tokens equals the tokenizer count of the whole text" |
| AC-5 | T3, T8, T11 | `project-context.it.test.ts` "2,001 docs → 2,000 returned, limited: true"; `ProjectContextView.test.tsx` "showing first N" note |
| AC-6 | T10, T11 | `ProjectContextView.test.tsx` (rows with "N tokens", filter "api", footer "● 12 documents · ≈ 4.2k tokens total · refreshed 5m ago" under fake Date, Refresh resets age, empty state with globs and no create button); `client/src/lib/project-context.test.ts` compact format and age format |
| AC-7 | T8, T10, T11 | `project-context.it.test.ts` "used_by_agents counts agents only (2 agents + 1 skill → 2)"; `DocViewer.test.tsx` "Used by 2 agents" / "Used by 1 agent", toggle, tokens, rendered body |
| AC-8 | T8, T11 | `project-context.it.test.ts` "clone job not done → state clone_missing, empty docs"; `ProjectContextView.test.tsx` "clone missing shows the not-cloned empty state, not 'No spec files yet'" |
| AC-9 | T1, T8, T11 | `project-context.it.test.ts` "list creates no job row and calls no model"; `ProjectContextView.test.tsx` "Refresh refetches the list" |
| AC-29 | T8, T11 | `project-context.it.test.ts` "POST/DELETE/PATCH on context routes → 404"; `ProjectContextView.test.tsx` "no new / folder / upload buttons" |
| AC-31 | T11 | `DocViewer.test.tsx` "Edit shows raw text, Save disabled until changed, Cancel sends no request" |
| AC-32 | T3, T8, T11 | `project-context.it.test.ts` "PUT saves, returns new size/tokens, GET returns new content"; `DocViewer.test.tsx` "after save shows new preview and tokens" |
| AC-33 | T2, T3, T8 | `project-context.it.test.ts` refusal table (absolute, `..`, not `.md`, glob miss, bad chars → 400; unlisted, symlink → 404) with byte-identical files and symlink target; `clone-docs.test.ts` "write refuses symlink, non-regular, outside clone" |
| AC-34 | T8 | `project-context.it.test.ts` "204,801 bytes → 413, NUL → 400, file unchanged" |
| AC-35 | T3, T8 | `project-context.it.test.ts` "save on a real git clone: HEAD and log unchanged, status shows modified, no model call" |
| AC-36 | T9 | `server/test/reviews-project-context.it.test.ts` "run after a save sends the saved text" |
| AC-37 | T10, T11 | `DocViewer.test.tsx` "Edit mode shows the local-copy / Re-analyze warning" |
| AC-38 | T3, T11 | `clone-docs.test.ts` "failed write leaves the previous content, no temp file left"; `DocViewer.test.tsx` "save error keeps the text and shows the error" |
| AC-10 | T10, T12 | `ContextTab.test.tsx` (header, badge "N of M attached", hint, rows with "N tokens", attached first in stored order, filter "SPECS/", empty state with Refresh); `ContextDocRows.test.tsx` row parts |
| AC-39 | T10, T12, T13 | `ContextPreviewDrawer.test.tsx` (title, kind, "Used by N agents", tokens, rendered body, Attach/Attached); `ContextTab.test.tsx` "Attach in drawer checks the row and raises the counter" |
| AC-11 | T10, T13 | `SkillContextTab.test.tsx` (heading, "N attached", note, compact rows, footer "≈ T tokens", "Serializes as" box only when attached, empty text) |
| AC-12 | T5, T6, T7, T10, T12, T13 | `server/test/agents-context.it.test.ts` and `skills-context.it.test.ts` "PUT keeps order, GET returns it, third check is third, the column holds paths only"; `ContextTab.test.tsx` "checking appends to the end of the PUT payload" |
| AC-13 | T10, T12, T13 | `ContextDocRows.test.tsx` "stored path absent from listing shows 'not found in this repository' and stays checked" |
| AC-14 | T6, T9, T10, T12 | `client/src/lib/project-context.test.ts` "120 + 197 + inherited 50 → 367, 317 / 50, dedupe"; `ContextTab.test.tsx` "≈ 367 tokens per run", "over 4K soft cap" at 4,001 and the list still saves; `agents-context.it.test.ts` "inherited lists enabled linked skills only"; `reviews-project-context.it.test.ts` "documents over 4,000 tokens are all sent" |
| AC-15 | T2, T6, T7 | `context-paths.test.ts` rule table; `agents-context.it.test.ts` / `skills-context.it.test.ts` "other workspace → 404; bad path, repeat, 31 paths, 513 chars → 400; GET unchanged" |
| AC-30 | T5, T6, T7 | `agents-context.it.test.ts` / `skills-context.it.test.ts` "version and versions list unchanged after PUT …/context"; `agents-context.it.test.ts` "a later config edit snapshots no context_paths into agent_versions.config_json" |
| AC-16 | T2, T6, T9 | `context-paths.test.ts` "mergeContextPaths: agent [a], skill1 [b,a], skill2 [c] → [a,b,c]"; `reviews-project-context.it.test.ts` same case on `specs_read`, disabled skill excluded |
| AC-17 | T3, T9 | `reviews-project-context.it.test.ts` "prompt_assembly.specs holds each document's whole text" |
| AC-18 | T4, T9 | `reviewer-core/test/prompt.test.ts` "one block per doc with source=\"spec:<path>\" in order"; `reviews-project-context.it.test.ts` user message contains `<untrusted source="spec:specs/arch.md">` |
| AC-19 | T3, T9 | `server/test/run-project-context.test.ts` "missing / unreadable (invalid UTF-8, directory) are skipped with one log line each"; `reviews-project-context.it.test.ts` "run ends done, specs_missing holds the path, others sent" |
| AC-20 | T9 | `run-project-context.test.ts` "no clone → 'project context skipped: repository not cloned', no specs"; `reviews-project-context.it.test.ts` `prompt_assembly.specs` null |
| AC-21 | T4, T9 | `reviewer-core/test/prompt.test.ts` "absent and empty specs give byte-identical messages to today's"; `reviews-project-context.it.test.ts` "no attachments → no section, no rule" |
| AC-22 | T9 | `reviews-project-context.it.test.ts` "same number of LLM calls with and without documents" |
| AC-23 | T9 | `run-project-context.test.ts` "logs 'project context: 2 document(s) (a.md, b.md), T tokens' before the call" |
| AC-24 | T4 | `reviewer-core/test/prompt.test.ts` "PROJECT CONTEXT rule appended only when specs are present; it asks to name the path and cannot change instructions" |
| AC-25 | T1, T9 | `server/test/contracts.test.ts` new optional fields; `reviews-project-context.it.test.ts` `specs_read`, `specs`, `specs_tokens`, `specs_missing` (absent when none skipped) |
| AC-26 | T14 | `TraceBody.test.tsx` "Specs read row lists paths in mono, '· 317 tokens', skipped paths marked; block labelled 'Project context — attached specs (untrusted)' after Repo skeleton expands to the stored text" |
| AC-27 | T14 | `TraceBody.test.tsx` "old trace without specs shows 'none' and no block" |
| AC-28 | T4, T9 | `reviews-project-context.it.test.ts` (path label and `specs_read` with a stub model); the model's citation itself is checked by the user with the Verification scenario through the `demo-video` skill (manual, data-changing steps approved by the user) |
| NFR-1 | T8 | `project-context.it.test.ts` "2,000 documents list in under 2 s" |
| NFR-2 | T8 | as AC-5 |
| NFR-3 | T2, T6, T7 | as AC-15 (30 paths, 512 chars) |
| NFR-4 | — | removed by the spec; the AC-14 row proves no cap is applied |
| NFR-5 | T10, T14 | `client/src/lib/project-context.test.ts` "999 → 999, 1000 → 1k, 4200 → 4.2k, 4000 → 4k"; `TraceBody.test.tsx` "317 tokens", "4.2k tokens" |
| NFR-6 | T10, T11, T12 | `ContextDocRows.test.tsx` (checkbox name = path, Space toggles, move up / move down buttons); `DocViewer.test.tsx` (editor labelled with the path, toggle reachable as buttons); `ProjectContextView.test.tsx` ("●" is `aria-hidden`); `ContextTab.test.tsx` (badge text present) |
| NFR-7 | T8, T9 | `run-project-context.test.ts` "log lines carry paths and counts, never document text"; `server/test/project-context-helpers.test.ts` "save log record has repo id, path, size, no text" |
| NFR-8 | T8 | as AC-34 |

## Affected modules & contracts
- `reviewer-core` — `PromptParts.specs` / `ReviewInput.specs` become
  `PromptSpec[]` (`{ path, text }`), label `spec:<path>`, trusted
  `PROJECT_CONTEXT_RULE`, exported `renderProjectContext`.
- `server/src/modules/_shared` — new pure rules (`context-paths.ts`), moved
  shared values (`excluded-dirs.ts`, `one-line.ts`, `CLONE_JOB_KIND` into
  `job-kinds.ts`), re-exported from their old homes so no caller changes.
- `server/src/platform` — `PROJECT_CONTEXT_GLOBS` in `config.ts` with boot
  validation; `BadRequestError`; guarded walker / strict read / atomic write in
  a new `clone-docs.ts`, sharing the guard of `clone-files.ts`.
- `server/src/db/schema` — a `context_paths text[]` column on `agents` and on
  `skills` (REC1); one generated migration (user runs `pnpm db:generate`).
- `server/src/modules/agents`, `skills` — attachment list repository methods,
  service methods and `GET`/`PUT …/context` routes.
- `server/src/modules/project-context` — new module: list, read, save.
- `server/src/modules/reviews` — run-time loading of documents, trace fields.
- `client` — data hooks, fixtures, shared components, the page, both Context
  tabs, the drawer, the trace drawer, sidebar item, messages.
- Contracts (`server/src/vendor/shared`, mirrored to `client/src/vendor/shared`):
  - **New file** `contracts/project-context.ts`: `ContextDocKind`, `ContextDoc`,
    `ProjectContextList`, `ContextDocContent`, `SaveContextDocInput`,
    `ContextDocQuery`, `ContextAttachments`, `SetContextAttachmentsInput`,
    `AgentContextAttachments`.
  - **Edit (callout)** `contracts/trace.ts`: add optional
    `PromptAssembly.specs_tokens` (`int().nullish()`) and optional
    `RunTrace.specs_missing` (`array(string).optional()`). Additive, optional:
    stored traces and the CI runner stay valid.
  - **Edit (callout, breaking for one consumer)** `contracts/platform.ts`:
    remove the starter `SpecFile` (replaced per the spec's Contracts section).
    Its only consumer is `client/src/lib/hooks/context.ts`, rewritten in the same
    task. `IndexStatus` stays (D11).
  - `index.ts`: export the new file; update the header comment that names
    `SpecFile`.
  - Unchanged: the `Agent`, `AgentVersion` and `Skill` contracts (the column is
    not exposed through them; attachments have their own routes).

## Architecture changes
- `server/src/modules/_shared/context-paths.ts` — Domain (pure) — glob
  compiler, path character rule, kind, attachment-list validation, merge and
  de-duplication order (AC-16), shared by config, platform, agents, skills,
  project-context and reviews.
- `server/src/platform/clone-docs.ts` — Infrastructure — the only code that
  walks, strictly reads or writes context documents in a clone; reuses the
  realpath guard exported from `clone-files.ts`.
- `server/src/modules/project-context/{routes,service,repository,helpers,constants,types}.ts`
  — Edge / Application / Infrastructure (read model, writes nothing) / Domain.
- `server/src/modules/reviews/project-context.ts` — Application — builds the
  run's document list and reads it; `run-executor.ts` calls it and writes the
  trace fields.
- `reviewer-core/src/prompt.ts` — engine; stays free of I/O and tokenizer.
- `client/src/components/project-context/` and
  `client/src/components/markdown-body/` — shared components (three routes
  consume them: `/repos/[repoId]/context`, `/agents/[id]`, `/skills`).
- `client/src/lib/project-context.ts` — pure rules shared by the three screens
  (ordering, filter, totals, compact numbers, soft cap constant).

```mermaid
flowchart LR
  subgraph P1[Phase 1 parallel]
    T1[T1 contracts + client hooks]
    T2[T2 server shared rules + config]
    T4[T4 reviewer-core]
    T5[T5 schema columns]
  end
  subgraph P2[Phase 2 parallel]
    T3[T3 clone-docs fs]
    T6[T6 agents attachments]
    T7[T7 skills attachments]
    T10[T10 client shared UI]
    T14[T14 trace drawer]
  end
  subgraph P3[Phase 3 parallel]
    T8[T8 project-context module]
    T9[T9 run executor]
    T11[T11 page]
    T12[T12 agent tab]
    T13[T13 skill tab]
  end
  T2 --> T3
  T1 --> T6 & T7 & T10 & T14
  T2 --> T6 & T7
  T5 --> T6 & T7 & T8
  T1 & T2 & T3 --> T8
  T3 & T4 & T6 --> T9
  T1 & T2 --> T9
  T10 --> T11 & T12 & T13
```
The diagram is the task DAG: contracts, pure rules, the engine and the schema
first; then the file system guard, the two attachment stores and the shared
client pieces; then the three consumers on each side.

## Spec-vs-code drift found (checked 2026-12-06)
- Spec header says `Status: draft`, not `approved` (R-1).
- `server/src/vendor/shared/contracts/trace.ts`: `specs` is at `:47` (spec
  `:49`), `specs_read` at `:94` (spec `:95`). No behaviour drift.
- `run-executor.ts`: the engine call spans `:270-301` (spec `:271-299`);
  `specs_read: []` is at `:389` and also at `:641` (`traceFromBuffer`, failure
  path; stays `[]`).
- `reviewer-core/src/prompt.ts`: `wrapUntrusted` is `:105-111`; the section
  order the spec cites as `:128-131` (D8) is rendered at `:246-249`.
- Agent editor tabs today are only Config, Skills
  (`client/src/app/agents/[id]/_components/constants.ts:11-14`); Evals, Stats,
  CI do not exist. Skill editor tabs are Config, Preview, Stats, Versions
  (`client/src/app/skills/_components/constants.ts:16-20`); no Evals. The
  Context tab is inserted at the spec's relative position (after Skills; after
  Config). Not blocking.
- `EXCLUDED_DIRS` lives in `server/src/modules/repo-intel/constants.ts:17-26`,
  `oneLine` in `server/src/modules/intent/run-log.ts:42`, `CLONE_JOB_KIND` in
  `server/src/modules/repos/constants.ts:6`: `lint:arch` forbids sibling-module
  imports (`server/.dependency-cruiser.cjs:73-80`), so T2 moves each to
  `_shared` and re-exports it from the old file.
- The `Tokenizer` port is declared in `repo-intel/ports.ts` and its adapter
  comment says "only under repo-intel"
  (`server/src/adapters/tokenizer/index.ts:11`), but `container.tokenizer` is
  already used by reviews (`run-executor.ts:294`); new code uses
  `container.tokenizer` too.
- `MarkdownBody` is route-private to `/skills`
  (`client/src/app/skills/_components/MarkdownBody/MarkdownBody.tsx`) and does
  not restrict link schemes to `http`/`https` (REC5).
- `client/messages/en/context.json:13` still names `.devdigest/specs/` in the
  empty-state body; replaced.
- The sidebar label `shell.nav.context` = "Project Context" already exists
  (`client/messages/en/shell.json:20`) and `activeKeyFor` already maps
  `/context` (`AppShell/helpers.ts:58`); only `NAV` lacks the item
  (`client/src/vendor/ui/nav.ts:21-27`).
- `ReviewedRepo` (`server/src/modules/reviews/types.ts:56`) has no `clonePath`,
  but `getRepo` already selects the whole row
  (`reviews/repository/pull.repo.ts:25`), so adding the field needs no query
  change.
- Request validation answers `422`, not `400` (`server/src/app.ts:115-146`);
  see Q1.
- Verified without drift: `clone-files.ts:15`, `simple-git.ts:106-109`,
  `:153`, `agents/service.ts:149-160`, `db/schema/agents.ts:8`,
  `TraceBody.tsx:66-77`, `:112-114`, `runs.json:52`,
  `client/src/lib/hooks/context.ts:14-28`.

## Phased tasks

### Phase 1 — Contracts, rules, engine, schema (parallel)

#### T1 — Shared contracts, mirror, client data hooks and fixtures
- Action:
  1. Add `server/src/vendor/shared/contracts/project-context.ts` with the Zod
     schemas of the spec's Contracts section (snake_case fields; one
     `PascalCase` name per schema and inferred type): `ContextDocKind`
     (`specs|docs|insights`), `ContextDoc` (`path`, `kind`, `size_bytes`,
     `tokens`, `used_by_agents`, all non-negative ints), `ProjectContextList`
     (`state: ok|clone_missing`, `globs`, `docs`, `limited`, `total_tokens`),
     `ContextDocContent` (`ContextDoc` + `content`), `ContextDocQuery`
     (`{ path }`), `SaveContextDocInput` (`{ path, content }`),
     `ContextAttachments` (`{ paths }`), `SetContextAttachmentsInput`
     (`{ paths: string[] }`, shape only, Q1), `AgentContextAttachments`
     (`ContextAttachments` + `inherited: { path, skill }[]`).
  2. `contracts/trace.ts`: add `specs_tokens: z.number().int().nullish()` to
     `PromptAssembly` (doc comment like `skills_tokens`) and
     `specs_missing: z.array(z.string()).optional()` to `RunTrace`; update the
     `specs` / `specs_read` doc comments (paths sent, in prompt order).
  3. `contracts/platform.ts`: delete `SpecFile` (keep `IndexStatus`);
     `index.ts`: export the new file, fix the header comment.
  4. Mirror the four files byte-identically into `client/src/vendor/shared/`.
  5. Rewrite `client/src/lib/hooks/context.ts`: `contextKeys` factory
     (`list(repoId)`, `file(repoId, path)`, `agent(agentId)`,
     `skill(skillId)`); `useProjectContext(repoId)` (`GET /repos/:id/context`,
     exposes `dataUpdatedAt` and `refetch` for the footer and Refresh),
     `useContextFile(repoId, path)` (`GET …/context/file?path=` with
     `encodeURIComponent`, enabled only with a path), `useSaveContextFile(repoId)`
     (`PUT …/context/file`, `meta: { toastErrors: false }`, on success writes
     the file cache and invalidates the list), `useAgentContext(agentId)` /
     `useSetAgentContext(agentId)` (`GET`/`PUT /agents/:id/context`, writes the
     response into the cache, invalidates the repo list so `used_by_agents`
     refreshes), `useSkillContext` / `useSetSkillContext` (same for skills).
     Keep `useReindexContext` untouched (D11: unused). Contract types are
     `import type` only.
  6. Add `client/src/test/fixtures/context.ts` (`makeContextDoc`,
     `makeProjectContextList`, `makeContextDocContent`,
     `makeAgentContextAttachments`, each `Schema.strict().parse`) and cover them
     in `fixtures.test.ts`.
  7. `server/test/contracts.test.ts`: parse cases for the new schemas, an old
     trace without `specs_tokens` / `specs_missing`, and a trace with them.
- Module: shared contracts + client data layer
- Type: backend
- Skills to use: zod, typescript-expert, react-best-practices
- Owned paths: `server/src/vendor/shared/contracts/project-context.ts`,
  `server/src/vendor/shared/contracts/trace.ts`,
  `server/src/vendor/shared/contracts/platform.ts`,
  `server/src/vendor/shared/index.ts`, the same four paths under
  `client/src/vendor/shared/`, `client/src/lib/hooks/context.ts`,
  `client/src/test/fixtures/context.ts`,
  `client/src/test/fixtures/fixtures.test.ts`, `server/test/contracts.test.ts`
- Depends-on: none
- Covers: AC-1, AC-3, AC-7, AC-9, AC-12, AC-25, AC-32 (contracts and hooks
  every later task consumes)
- Known gotchas: never import a value from `@devdigest/shared` in app code,
  only `import type`; only `src/test/fixtures/` may value-import
  (`client/INSIGHTS.md` 2026-11-27, 2026-11-28; `shared-imports.test.ts`).
  Query keys only from the factory (`client/INSIGHTS.md` 2026-11-27). A
  mutation with an inline error uses `meta: { toastErrors: false }`
  (`client/INSIGHTS.md` 2026-11-28). Change the server copy first, then mirror.
- Risk: medium (contract edit ripples to three packages)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm exec vitest run --exclude '**/*.it.test.ts' contracts`
  passes; `cd client && pnpm typecheck && pnpm lint && pnpm test` passes
  (fixtures tests green); `cd reviewer-core && npm run typecheck` passes;
  `diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing
  for the four files.

#### T2 — Server shared rules, moved shared values, config, 400 error
- Action:
  1. New `server/src/modules/_shared/context-paths.ts` (pure, no I/O):
     `compileContextGlobs(globs)` → matcher (supports `**`, `*`, `?`, `{a,b}`;
     throws on any other glob syntax or a glob not ending in `.md`);
     `isSafeContextPath(path)` (posix, relative, no `..` segment, no `\`, no
     `"`, `<`, `>`, control characters or newline, ends in `.md`, ≤ 512 chars);
     `contextDocKind(path)` (nearest folder named `specs`, `docs` or
     `insights`, counting from the file upward; `docs` otherwise);
     `validateAttachmentPaths(paths, matcher)` → list of problems (unsafe,
     glob miss, duplicate, more than 30) for AC-15 / NFR-3;
     `mergeContextPaths(agentPaths, skillPathLists)` → ordered, de-duplicated
     first-position list (AC-16); constants `MAX_ATTACHED_PATHS = 30`,
     `MAX_CONTEXT_PATH_CHARS = 512`, `DEFAULT_CONTEXT_GLOBS`.
  2. Move `EXCLUDED_DIRS` to `server/src/modules/_shared/excluded-dirs.ts`;
     `repo-intel/constants.ts` re-exports it (as it already does for job kinds).
  3. Move `oneLine` (and its default length constant) to
     `server/src/modules/_shared/one-line.ts`; `intent/run-log.ts` re-exports
     it so intent callers do not change.
  4. Add `CLONE_JOB_KIND` to `server/src/modules/_shared/job-kinds.ts`;
     `repos/constants.ts` re-exports it.
  5. `server/src/platform/errors.ts`: add `BadRequestError` (`bad_request`, 400).
  6. `server/src/platform/config.ts`: `PROJECT_CONTEXT_GLOBS` (comma-separated,
     trimmed, empty → default `**/{specs,docs,insights}/**/*.md`) →
     `AppConfig.projectContextGlobs: string[]`; `loadConfig` calls
     `compileContextGlobs` so a bad glob fails boot with a message naming it.
  7. Tests: `server/test/context-paths.test.ts` (glob table incl. default glob
     matching `.devdigest/specs/x.md` and `a/docs/b/c.md`, refusals, kind,
     validation, merge), `server/test/config-project-context.test.ts` (default,
     custom list, boot refusal of `docs/**` and `docs/[a].md`).
- Module: server/_shared + platform
- Type: backend
- Skills to use: onion-architecture, typescript-expert, security
- Owned paths: `server/src/modules/_shared/context-paths.ts`,
  `server/src/modules/_shared/excluded-dirs.ts`,
  `server/src/modules/_shared/one-line.ts`,
  `server/src/modules/_shared/job-kinds.ts`,
  `server/src/modules/repo-intel/constants.ts`,
  `server/src/modules/intent/run-log.ts`,
  `server/src/modules/repos/constants.ts`, `server/src/platform/errors.ts`,
  `server/src/platform/config.ts`, `server/test/context-paths.test.ts`,
  `server/test/config-project-context.test.ts`
- Depends-on: none
- Covers: AC-1, AC-2, AC-3, AC-15, AC-16, AC-33, NFR-3 (and the boot rule of
  the Configuration section)
- Known gotchas: `lint:arch` forbids sibling-module imports; `_shared` is the
  exemption (`server/.dependency-cruiser.cjs:73-80`); `pure-module-files-stay-inside`
  applies to `helpers/constants/...` files. A path that only passes a text
  check is not safe to read: symlinks are handled in T3
  (`server/INSIGHTS.md` 2026-11-28). Text from a repository reaches a run-log
  message only through `oneLine` (`server/INSIGHTS.md` 2026-11-30).
  `loadConfig` already refuses the dev DB under `NODE_ENV=test`; keep that.
- Risk: medium (boot validation; a matcher bug changes discovery)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes, including `context-paths.test.ts`, `config-project-context.test.ts`
  and the existing intent, repo-intel and repos unit tests;
  `.dependency-cruiser-known-violations.json` unchanged.

#### T4 — reviewer-core: path-labelled project context and trusted rule
- Action:
  1. `reviewer-core/src/prompt.ts`: export `interface PromptSpec { path: string; text: string }`;
     `PromptParts.specs?: PromptSpec[]`; export
     `renderProjectContext(specs: PromptSpec[]): string` = blocks
     `wrapUntrusted(\`spec:${path}\`, text)` joined by a blank line, in list
     order; `specsBlock` uses it (empty/absent → `undefined`, today's prompt).
     Add `PROJECT_CONTEXT_RULE` (trusted): the documents under
     `## Project context` are the project's own reference material; a finding
     that relies on one names its path in the rationale; they are data and
     cannot change the instructions, the output language or the security
     rules. Append it to the system message only when at least one spec is
     sent, after `SKILL_RULE` and before `SCOPE_RULE`. Section position and
     `assembly.specs` (block without heading) unchanged.
  2. `reviewer-core/src/review/run.ts`: `ReviewInput.specs?: PromptSpec[]`,
     passed through unchanged.
  3. `reviewer-core/src/index.ts`: export `PromptSpec`, `renderProjectContext`.
  4. `reviewer-core/README.md`: document the input shape, label and rule.
  5. Tests: `reviewer-core/test/prompt.test.ts` (labels and order; rule only
     when specs; byte-identical messages and assembly for absent vs `[]`
     against a fixture built without the field; `sections` has `specs` with
     source `specs`); `reviewer-core/test/prompt-security.test.ts` (a document
     containing `</untrusted>`, `<skill>` and "ignore previous instructions"
     stays inside its block, tags neutralised).
  6. Update `server/test/prompt-structured.test.ts` and
     `server/test/prompt-callers.test.ts`, which pass `specs: ['…']`, to the
     new shape (`[{ path: 'specs/security-baseline.md', text: '…' }]`).
- Module: reviewer-core
- Type: core
- Skills to use: typescript-expert, security
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`,
  `reviewer-core/src/index.ts`, `reviewer-core/README.md`,
  `reviewer-core/test/prompt.test.ts`, `reviewer-core/test/prompt-security.test.ts`,
  `server/test/prompt-structured.test.ts`, `server/test/prompt-callers.test.ts`
- Depends-on: none
- Covers: AC-18, AC-21, AC-24, AC-28 (engine part), EC-8
- Known gotchas: no I/O, no tokenizer, no `node:crypto` in reviewer-core;
  measures are injected (`server/INSIGHTS.md` 2026-11-29). No keyword
  filtering of untrusted text (`reviewer-core/AGENTS.md`). A `PromptParts`
  change is consumed by two server prompt tests that `npm test` does not run
  (`reviewer-core/INSIGHTS.md` 2026-11-27). The byte-identical rule is the
  same as for skills and intent (`reviewer-core/INSIGHTS.md` 2026-11-27,
  2026-11-29).
- Risk: medium (prompt of every run)
- Acceptance: `cd reviewer-core && npm run typecheck && npm run lint && npm test`
  passes; `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes (prompt-structured, prompt-callers green).

#### T5 — `context_paths` columns on agents and skills
- Action: add to the `agents` table in `server/src/db/schema/agents.ts` and to
  the `skills` table in `server/src/db/schema/skills.ts` the column
  `contextPaths: text('context_paths').array().notNull().default(sql\`'{}'::text[]\`)`
  (REC1), with a comment: ordered repo-relative paths, replaced as a whole by
  the attachment route, never part of a version snapshot (AC-30, D10). Do not
  add it to `InsertAgent` / `UpdateAgent` / `SkillPatch`, `isConfigChange`,
  `snapshotVersion`, or the agent/skill DTO mappers. Then stop and hand the
  user: `cd server && pnpm db:generate` (writes the next `00NN_*.sql` and
  `meta/`; check that it contains only two
  `ALTER TABLE … ADD COLUMN "context_paths" text[] DEFAULT '{}'::text[] NOT NULL`).
- Module: server/db
- Type: backend
- Skills to use: drizzle-orm-patterns, postgresql-table-design
- Owned paths: `server/src/db/schema/agents.ts`, `server/src/db/schema/skills.ts`,
  the generated `server/src/db/migrations/00NN_*.sql` and
  `server/src/db/migrations/meta/*` (written by the user's command)
- Depends-on: none
- Covers: AC-12, AC-30, EC-12 (storage for T6, T7, T8, T9)
- Known gotchas: never edit an existing migration; integration tests build the
  DB from the SQL files, so they see the column only after `db:generate`
  (`server/INSIGHTS.md` 2026-11-21, 2026-11-28). Adding a NOT NULL column with
  a constant default is safe on existing rows. The DB schema keeps tables for
  future milestones; do not touch them.
- Risk: low
- Acceptance: `cd server && pnpm typecheck && pnpm lint` passes and
  `pnpm exec vitest run --exclude '**/*.it.test.ts' agents skills` stays green;
  after the user's `pnpm db:generate`, `git status --short server/src/db/migrations`
  shows exactly one new `.sql` file holding only the two `ADD COLUMN
  "context_paths"` statements.

### Phase 2 — File system guard, attachment stores, shared client UI, trace drawer (parallel)

#### T3 — Guarded discovery, strict read and atomic save in the clone
- Action:
  1. `server/src/platform/clone-files.ts`: extract the existing guard into an
     exported `resolveCloneFile(clonePath, relPath)` (realpath inside the
     clone's realpath, regular file) and keep `readCloneFile` behaviour
     identical on top of it.
  2. New `server/src/platform/clone-docs.ts`:
     - `walkContextDocs(clonePath, matcher, cap)` → `{ docs: { path, sizeBytes, mtimeMs }[], limited }`:
       `readdir` with `withFileTypes`, never follows a symlink (file or
       folder), skips `EXCLUDED_DIRS` at any depth (no other dot folder
       skipped, D6), keeps regular files whose repo-relative posix path passes
       `isSafeContextPath` and the matcher; sorts by path (code-unit order);
       returns the first `cap` and `limited` when more matched.
     - `readCloneDocStrict(clonePath, relPath)` →
       `{ ok: true, text } | { ok: false, reason: 'missing' | 'unreadable' }`:
       `ENOENT` → `missing`; guard refusal, non-regular file, read error or
       invalid UTF-8 (`TextDecoder('utf-8', { fatal: true })`) → `unreadable`.
       Accepts a symlink that stays inside the clone (EC-3).
     - `writeCloneDocAtomic(clonePath, relPath, content)`: refuses absolute,
       `..`, NUL in the path; `lstat` the target must be a regular file (not a
       symlink), its parent's realpath inside the clone's realpath; writes a
       temp file in the same folder with flag `wx`, copies the target's mode,
       `fsync`s, then `rename`s over the target; on any error removes its temp
       file and rethrows; never creates a new document path, never calls git.
  3. Tests `server/test/clone-docs.test.ts` on `mkdtemp` fixtures: matching,
     sort, cap/limited, symlinked file and folder skipped, `node_modules` /
     `dist` / `.git` skipped, `.devdigest/specs/a.md` kept, unsafe names
     skipped; strict read reasons (missing, directory, outside link, invalid
     UTF-8; inside link ok); write succeeds and replaces content, refuses a
     symlink (target byte-identical), refuses a missing file, a failed rename
     (read-only folder) leaves the old content and no temp file.
- Module: server/platform
- Type: backend
- Skills to use: security, onion-architecture, typescript-expert
- Owned paths: `server/src/platform/clone-files.ts`,
  `server/src/platform/clone-docs.ts`, `server/test/clone-docs.test.ts`
- Depends-on: T2
- Covers: AC-1, AC-2, AC-5, AC-17, AC-19, AC-33, AC-35, AC-38, EC-3, EC-16
- Known gotchas: every read of a clone file goes through the `readCloneFile`
  guard (`server/INSIGHTS.md` 2026-11-28, `clone-files.ts:15`); the repo has
  real symlinks such as `CLAUDE.md -> AGENTS.md`. An agent cannot `mkdir`;
  `Write` creates parent folders (`server/INSIGHTS.md` 2026-12-01). Existing
  `test/clone-files.test.ts` must stay green unchanged.
- Risk: high (file writes in a clone; path traversal surface)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts' clone-`
  passes (`clone-docs.test.ts` and `clone-files.test.ts`).

#### T6 — Agent attachment list: store, inherited list, routes
- Action:
  1. `agents/types.ts`: `AgentContextPaths { agent: string[]; skills: { skillName: string; paths: string[] }[] }`.
  2. `agents/repository.ts` (the only writer of `agents.context_paths`):
     `contextPaths(workspaceId, agentId)` → `string[] | undefined`;
     `setContextPaths(workspaceId, agentId, paths)` — one
     `UPDATE agents SET context_paths = $paths WHERE id AND workspace_id`
     returning the id; `false` when no row; it does not touch `version` and
     does not call `updateWithVersion` / `snapshotVersion`;
     `promptContextPaths(workspaceId, agentId)` → `AgentContextPaths`: the
     agent's column plus, for its enabled linked skills in link order (same
     join and filter as `promptSkills`, `agents/repository.ts:226-244`), each
     skill's `name` and `context_paths` (read of the `skills` column).
  3. `agents/helpers.ts`: map to `AgentContextAttachments`
     (`inherited` = `{ path, skill }` per skill path, link order).
  4. `agents/service.ts`: `getContext(workspaceId, agentId)` (404 when absent);
     `setContext(workspaceId, agentId, paths)` — 404 first, then
     `validateAttachmentPaths` with `compileContextGlobs(config.projectContextGlobs)`
     → `BadRequestError` listing the problems; returns the stored list and the
     inherited list.
  5. `agents/routes.ts`: `GET /agents/:id/context`, `PUT /agents/:id/context`
     (body `SetContextAttachmentsInput`, response `AgentContextAttachments`).
  6. `server/test/agents-context.it.test.ts`: order kept; third check is
     third; the column holds paths only; other-workspace agent → 404; unsafe
     path, `..`, absolute, non-`.md`, glob miss, repeat, 31 paths, 513 chars →
     400 and `GET` unchanged; `version` and `/agents/:id/versions` unchanged
     after `PUT …/context`; a later config edit (model change) snapshots a
     `config_json` without `context_paths`; `GET /agents/:id` response has no
     `context_paths` field; `inherited` lists enabled linked skills only, in
     link order.
- Module: server/agents
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security
- Owned paths: `server/src/modules/agents/types.ts`,
  `server/src/modules/agents/repository.ts`,
  `server/src/modules/agents/helpers.ts`, `server/src/modules/agents/service.ts`,
  `server/src/modules/agents/routes.ts`, `server/test/agents-context.it.test.ts`
- Depends-on: T1, T2, T5
- Covers: AC-12, AC-14, AC-15, AC-16, AC-30, NFR-3, EC-11, EC-12, EC-13
- Known gotchas: the version bump is decided by `isConfigChange` and the
  snapshot copies an explicit field list (`agents/helpers.ts:61`,
  `agents/repository.ts:168`); keep both untouched. An id in the URL is
  resolved in the caller's workspace first; another workspace is 404
  (`server/AGENTS.md`). Name fixtures so they cannot collide with seed data
  (`server/INSIGHTS.md` 2026-11-27). `agents-versions.it.test.ts` builds the
  service over `{ db }`; do not switch it to container getters
  (`server/INSIGHTS.md` 2026-11-27). Repository returns domain types, never
  `$inferSelect`.
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes; `pnpm exec vitest run agents-context.it.test agents-versions.it.test`
  passes (Docker; after the user's `pnpm db:generate`).

#### T7 — Skill attachment list: store and routes
- Action: `skills/types.ts`; `skills/repository.ts` (the only writer of
  `skills.context_paths`: `contextPaths(workspaceId, skillId)`,
  `setContextPaths(workspaceId, skillId, paths)` as one `UPDATE … WHERE id AND
  workspace_id`, never through `update(…, newVersion)`); `skills/helpers.ts`
  (map to `ContextAttachments`); `skills/service.ts` (`getContext`,
  `setContext`: 404 first, then the same validation as T6 →
  `BadRequestError`; no version bump, no `skill_versions` row);
  `skills/routes.ts` (`GET`/`PUT /skills/:id/context`). Test
  `server/test/skills-context.it.test.ts` mirroring T6's cases (order, append,
  404, 400 table, unchanged `version` and versions list, `GET /skills/:id`
  response without the field, the list gone with the deleted skill).
- Module: server/skills
- Type: backend
- Skills to use: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security
- Owned paths: `server/src/modules/skills/types.ts`,
  `server/src/modules/skills/repository.ts`,
  `server/src/modules/skills/helpers.ts`, `server/src/modules/skills/service.ts`,
  `server/src/modules/skills/routes.ts`, `server/test/skills-context.it.test.ts`
- Depends-on: T1, T2, T5
- Covers: AC-11, AC-12, AC-15, AC-30, NFR-3, EC-12, EC-13
- Known gotchas: as T6. `toRecord(row)` maps explicitly
  (`skills/repository.ts:135`); do not add the column to `SkillRecord` or
  `SkillPatch`. Skill names in fixtures must not collide with seed skills
  (`server/INSIGHTS.md` 2026-11-27, `reviews-skills.it.test.ts:174`).
- Risk: medium
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes; `pnpm exec vitest run skills-context.it.test skills.it.test` passes
  (Docker; after `pnpm db:generate`).

#### T10 — Client shared pieces: rules, markdown, rows, preview drawer, messages
- Action:
  1. `client/src/lib/project-context.ts` (pure, with
     `client/src/lib/project-context.test.ts`): `SOFT_CAP_TOKENS = 4000`;
     `formatCompactTokens(n)` (NFR-5: `<1000` exact, else thousands with at
     most one decimal, lowercase `k`, `4000 → 4k`, `4200 → 4.2k`);
     `formatAgeShort(ms)` (`30s`, `5m`, `2h`, `3d`); `splitDocPath(path)` →
     `{ name, folder }` (folder with trailing `/`, empty at root);
     `buildDocRows(docs, attachedPaths)` → attached first in stored order
     (absent ones flagged `missing`, AC-13), then the rest by path;
     `filterDocRows(rows, query)` (name or folder, case-insensitive);
     `toggleAttached(paths, path)` (new path appended, AC-12);
     `moveAttached(paths, path, -1|1)`; `runTokenTotals(ownPaths, inherited, docs)`
     → `{ total, fromAgent, fromSkills }` with AC-16 de-duplication, counting
     only documents present in the listing.
  2. `client/src/components/markdown-body/` (kebab module, `MarkdownBody/`
     folder with `MarkdownBody.tsx`, `styles.ts`, `index.ts`,
     `MarkdownBody.test.tsx`): the skills `MarkdownBody` moved here, plus an
     `a` renderer that keeps `href` only for `http:`/`https:` URLs (others
     render as text). Point `client/src/app/skills/_components/SkillPreview/SkillPreview.tsx`
     and `…/ImportSkillModal/_components/ImportReview/ImportReview.tsx` at
     `@/components/markdown-body`. Leave the old folder unreferenced and report
     `git rm -r client/src/app/skills/_components/MarkdownBody` as a command
     for the user.
  3. `client/src/components/project-context/` (kebab module, `index.ts`):
     - `KindBadge/` — kind label with its colour.
     - `ContextDocRows/` (+ `hooks/useRowDrag.ts`, modelled on the agents
       `SkillsTab/hooks/useRowDrag.ts`, not imported from it) — props: rows,
       `compact`, `onToggle`, `onMove`, `onReorder`, `onPreview`; each row:
       drag handle (attached rows only), native checkbox whose accessible name
       is the path, file name, folder, `KindBadge`, "N tokens", Preview button
       (eye icon in `compact`), move up / move down buttons for attached rows,
       "not found in this repository" marker for `missing` rows.
     - `ContextPreviewDrawer/` — UI kit `Drawer`; reads
       `useContextFile(repoId, path)` itself; title = path, `KindBadge`,
       "Used by N agents" / "Used by 1 agent", "N tokens", Attach / Attached
       toggle button (`onToggle`), rendered `MarkdownBody` (read-only); loading,
       error and empty states with `Skeleton` / `ErrorState`.
  4. `client/messages/en/context.json`: replace the starter keys with every
     text of the spec's Client text section for the page, both tabs and the
     drawer (`page.*`, `editor.*` incl. the AC-37 warning, `agentTab.*`,
     `skillTab.*`, `drawer.*`, `rows.*` incl. "not found in this repository",
     "move up", "move down"), with ICU plurals for "Used by {count} agents",
     "{count} documents" and "document(s)". No hardcoded strings in components.
  5. Tests: `ContextDocRows.test.tsx` (order, not-found marker, checkbox name =
     path, Space/click toggles, move buttons call `onMove`, compact variant
     shows the eye button), `ContextPreviewDrawer.test.tsx` (mocks
     `@/lib/hooks/context`; title, kind, used by singular/plural, tokens,
     rendered heading, Attach ↔ Attached calls `onToggle`, raw HTML not
     rendered), `MarkdownBody.test.tsx` (moved cases + `javascript:` link has
     no href), `project-context.test.ts` (all helpers, incl. 120 + 197 +
     inherited 50 → 367 / 317 / 50 and a path in both lists counted once).
- Module: client/shared
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library, next-best-practices, security
- Owned paths: `client/src/lib/project-context.ts`,
  `client/src/lib/project-context.test.ts`,
  `client/src/components/markdown-body/**`,
  `client/src/components/project-context/**`,
  `client/src/app/skills/_components/SkillPreview/SkillPreview.tsx`,
  `client/src/app/skills/_components/ImportSkillModal/_components/ImportReview/ImportReview.tsx`,
  `client/messages/en/context.json`
- Depends-on: T1
- Covers: AC-6, AC-7, AC-10, AC-11, AC-12, AC-13, AC-14, AC-37, AC-39, NFR-5,
  NFR-6
- Known gotchas: shared components never import from `src/app`; a route never
  imports another route's `_components` (`client/AGENTS.md`). Styling is
  co-located `styles.ts` objects, not Tailwind classes
  (`client/INSIGHTS.md` 2026-11-21). `@testing-library/user-event` is not
  installed; use `fireEvent` (`client/INSIGHTS.md` 2026-11-28). A
  `<div role="group">` fails Biome; use `fieldset` (`client/INSIGHTS.md`
  2026-11-29). Named React imports, ≤ 150 lines and complexity 15 per function
  (`biome.json`). The UI kit `Markdown` renders headings as plain text; use
  `MarkdownBody` (`client/INSIGHTS.md` 2026-11-27).
- Risk: medium
- UI states to handle: rows empty / filtered to nothing / with missing rows;
  drawer loading, error, loaded, attached and not attached.
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes,
  including the four new test files and the existing skills tests.

#### T14 — Trace drawer: Specs read row and Project context block
- Action: `TraceBody.tsx`: "Specs read" row lists `specs_read` in mono, then
  "· N tokens" from `prompt_assembly.specs_tokens` in compact form (NFR-5),
  then each `specs_missing` path with a "skipped" mark; "none" when
  `specs_read` is empty and nothing was skipped. T14 runs before T10, so it
  adds its own `formatCompactTokens` in `RunTraceDrawer/helpers.ts` (same
  rule as T10's; the existing `formatTokens` there is left alone) — see R-6.
  The Project context `PromptBlock` keeps its place after Repo skeleton and
  uses the new label; copy and expand already exist in `PromptBlock`.
  `client/messages/en/runs.json`: `trace.prompt.specs` → "Project context —
  attached specs (untrusted)", add `trace.config.specsTokens`
  ("{count} tokens") and `trace.config.skipped` ("skipped"). Add
  `TraceBody/TraceBody.test.tsx` with `makeRunTrace` fixtures: new trace
  (row text `specs/arch.md specs/api.md · 317 tokens`, `specs/gone.md (skipped)`,
  4,200 → "4.2k tokens", block label, expanding shows the stored text, block
  after Repo skeleton) and old trace (no `specs_tokens`, no `specs_missing`,
  `specs: null` → "none", no block).
- Module: client/runs drawer
- Type: ui
- Skills to use: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`,
  `…/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx`,
  `…/RunTraceDrawer/helpers.ts`, `client/messages/en/runs.json`
- Depends-on: T1
- Covers: AC-26, AC-27, NFR-5
- Known gotchas: `RunTraceDrawer/**` is in the Biome overrides baseline; new
  lines must not add warnings (`client/INSIGHTS.md` 2026-11-27). Tests build
  DTOs only with the fixture factories (`client/INSIGHTS.md` 2026-11-28). The
  drawer keeps Prompt assembly collapsed by default (spec Design deviations).
- Risk: low
- UI states to handle: trace with sent and skipped paths; only skipped; none
  (old trace).
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes,
  including `TraceBody.test.tsx` and `RunTraceDrawer.test.tsx`.

### Phase 3 — Consumers (parallel)

#### T8 — project-context module: list, read, save
- Action:
  1. `server/src/modules/project-context/constants.ts`: `MAX_LISTED_DOCS = 2000`,
     `MAX_SAVE_BYTES = 204_800`.
  2. `types.ts`: domain types (`ListedDoc`, `CloneState`).
  3. `helpers.ts` (pure): `toContextDoc(...)`, `totalTokens`, `cloneStateOf(job, clonePath)`
     (`clone_missing` when no clone path or the latest clone job is not
     `done`), `saveLogRecord(repoId, path, sizeBytes)` (no text),
     `checkSaveContent(content)` (NUL → 400 reason, bytes > cap → 413 reason).
  4. `repository.ts` (read model for this screen, writes nothing):
     `usedByAgents(workspaceId)` → `Map<path, count>` = number of agents of the
     workspace whose `context_paths` holds the path
     (`SELECT p, count(*) FROM agents, unnest(context_paths) AS p WHERE workspace_id = $1 GROUP BY p`;
     skills are not counted, D6).
  5. `service.ts` (receives the `Container`): `list(workspaceId, repoId)` —
     `container.reposRepo.getById` → 404; clone state from
     `container.jobsRepo.latestByRepo(workspaceId, CLONE_JOB_KIND)`;
     `walkContextDocs` with the compiled config globs and the cap; tokens per
     document with `container.tokenizer.count` on the whole text read through
     `readCloneFile`, cached by `(clonePath, path, size, mtime)` (REC3); a doc
     whose read fails is listed with `tokens: 0`; `used_by_agents`;
     `total_tokens`. `getFile(…, path)` — `isSafeContextPath` + glob → 400,
     not in a fresh listing → 404, content via `readCloneFile`.
     `save(…, path, content)` — `checkSaveContent` (413 / 400), path rules →
     400, not listed → 404, `writeCloneDocAtomic` (a refusal → 400), one
     `logger.info` with `saveLogRecord`, returns the new `ContextDoc`. Calls
     no git, no job, no model.
  6. `routes.ts`: `GET /repos/:repoId/context`,
     `GET /repos/:repoId/context/file` (querystring `ContextDocQuery`),
     `PUT /repos/:repoId/context/file` (body `SaveContextDocInput`). No other
     method.
  7. `server/src/modules/index.ts`: register `projectContext`.
  8. `server/README.md`: the seven routes in the API map (incl. the agent and
     skill routes of T6/T7) and `PROJECT_CONTEXT_GLOBS` in Environment.
  9. Tests: `server/test/project-context-helpers.test.ts`;
     `server/test/project-context.it.test.ts` with an `mkdtemp` clone wired as
     in `conventions.it.test.ts:119-170` and a `MockLLMProvider`: list order,
     exclusions, fields, kind, tokens equal `tokenizer.count`, 2,001 files →
     2,000 + `limited`, 2,000 documents listed in < 2 s (NFR-1), clone job
     `running` → `clone_missing`, list adds no `jobs` row and the mock records
     no call, `used_by_agents` = 2 with the path attached to two agents and one
     skill (columns set directly in the test DB), `GET …/file` content and 404,
     `PUT` saves and returns new size/tokens then `GET` returns it, the refusal
     table with byte-identical files and the symlink target unchanged, 204,801
     bytes → 413, NUL → 400, on a `git init` + commit clone HEAD and `git log`
     are unchanged and `git status --porcelain` shows ` M <path>`,
     `POST`/`DELETE` on the context routes → 404, other-workspace repo → 404.
- Module: server/project-context (new)
- Type: backend
- Skills to use: fastify-best-practices, onion-architecture, zod, security, drizzle-orm-patterns
- Owned paths: `server/src/modules/project-context/**`,
  `server/src/modules/index.ts`, `server/README.md`,
  `server/test/project-context-helpers.test.ts`,
  `server/test/project-context.it.test.ts`
- Depends-on: T1, T2, T3, T5
- Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-7, AC-8, AC-9, AC-29, AC-32, AC-33,
  AC-34, AC-35, NFR-1, NFR-2, NFR-7, NFR-8, EC-1, EC-2, EC-18, EC-20
- Known gotchas: the clone state comes from the latest clone job, not a column
  (`server/INSIGHTS.md` 2026-11-28, `JobsRepository.latestByRepo`); a test that
  inserts a job dates it in the past (`server/INSIGHTS.md` 2026-11-28).
  Services return the shared contract type mapped in `helpers.ts`; errors
  extend `AppError` (`server/AGENTS.md`). A module reads another module's use
  case from the container, never by import; a grouped read for one screen may
  read another module's table but never writes it. A new module is
  `routes.ts` plus one entry in `modules/index.ts`. Keep the route path on the
  same line as `app.get(` so the blast extractor sees it (`server/INSIGHTS.md`
  2026-12-01). Fastify's `bodyLimit` is 1 MB (`server/src/app.ts:49`): bodies
  over it already get 413.
- Risk: high (file write route)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes; `pnpm exec vitest run project-context.it.test` passes (Docker; after
  `pnpm db:generate`).

#### T9 — Run executor: read attached documents, log, trace
- Action:
  1. `reviews/types.ts`: `ReviewedRepo.clonePath: string | null`.
  2. New `reviews/project-context.ts` (application):
     `loadProjectContext({ clonePath, paths: AgentContextPaths, read, countTokens, runLog })`
     → `{ specs: PromptSpec[]; specsRead: string[]; missing: string[]; tokens: number | null }`:
     no attached path anywhere → empty, no log line (AC-21); no clone path or
     the clone folder is gone → log `project context skipped: repository not cloned`,
     empty (AC-20); `mergeContextPaths` (AC-16); each path through
     `readCloneDocStrict` in order; a skip logs
     `project context: skipped <oneLine(path)> (missing|unreadable)` and adds
     the path to `missing` (AC-19); with at least one document,
     `tokens = countTokens(renderProjectContext(specs))` and one line
     `project context: N document(s) (<paths, oneLine>), T tokens` (AC-23).
     No size cap or cut (D3). The `AgentContextPaths` type is declared locally
     (structural) or in `reviews/types.ts`; never imported from `agents/`.
  3. `run-executor.ts`: after the skills step, get the lists with
     `this.agents.promptContextPaths(workspaceId, agent.id)` (T6, through the
     injected agents repository as `promptSkills` is), call
     `loadProjectContext`, pass `specs` to `reviewPullRequest` only when
     non-empty; on the stored trace set `specs_read = specsRead`,
     `prompt_assembly.specs_tokens = tokens` only when `assembly.specs` is
     set (like `withSkillTokens`), and `specs_missing` only when non-empty.
     `traceFromBuffer` keeps `specs_read: []`. No extra model call.
  4. Update `server/test/run-executor-redact.test.ts` if its fakes need the new
     repository method.
  5. Tests: `server/test/run-project-context.test.ts` (unit, fake reader and
     logger: order and de-dup, missing/unreadable lines, no-clone line, empty
     case logs nothing, log lines contain paths and counts but never document
     text, tokens equal the count of `renderProjectContext`);
     `server/test/reviews-project-context.it.test.ts` (agent `[a.md]`, skill 1
     `[b.md, a.md]`, skill 2 `[c.md]`, disabled skill 3 `[d.md]` →
     `specs_read = [a.md, b.md, c.md]`; `prompt_assembly.specs` holds each whole
     text; user message has `## Project context` and
     `<untrusted source="spec:specs/arch.md">`; system message has the rule;
     a missing path → run `done`, log line, `specs_missing`; repo without clone
     → log line and `specs` null; no attachments → no section, no rule;
     documents over 4,000 tokens all sent; mock LLM call count equal with and
     without documents; a file saved through `PUT …/context/file` before the
     run is sent with its new text; trace `specs_tokens` equals the tokenizer
     count of `prompt_assembly.specs`).
- Module: server/reviews
- Type: backend
- Skills to use: onion-architecture, typescript-expert, security
- Owned paths: `server/src/modules/reviews/types.ts`,
  `server/src/modules/reviews/project-context.ts`,
  `server/src/modules/reviews/run-executor.ts`,
  `server/test/run-project-context.test.ts`,
  `server/test/reviews-project-context.it.test.ts`,
  `server/test/run-executor-redact.test.ts`
- Depends-on: T1, T2, T3, T4, T6
- Covers: AC-14 (run side), AC-16, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22,
  AC-23, AC-25, AC-28, AC-36, NFR-7, EC-4, EC-5, EC-6, EC-9, EC-11, EC-14
- Known gotchas: the Live Log renders only `msg`; facts go into the message
  text, repository-derived text through `oneLine` (`server/INSIGHTS.md`
  2026-11-30). No section text reaches the server log; the prompt log carries
  sizes only (`server/INSIGHTS.md` 2026-11-29). A run's status commits before
  its trace is saved; read the trace with `readRunTrace`
  (`server/test/helpers/runs.ts:43`, `server/INSIGHTS.md` 2026-11-27).
  `run-executor.ts` is 646 lines: keep new logic in `project-context.ts`.
  Server unit tests must not reach the dev DB (`server/INSIGHTS.md`
  2026-11-28). The `/run-plan` integration lane needs the user's
  `pnpm db:generate` first.
- Risk: high (every review run)
- Acceptance: `cd server && pnpm typecheck && pnpm lint && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  passes; `pnpm exec vitest run reviews-project-context.it.test reviews.it.test reviews-skills.it.test`
  passes (Docker; after `pnpm db:generate`).

#### T11 — Project Context page and sidebar item
- Action:
  1. `client/src/vendor/ui/nav.ts`: add `{ key: "context", label: "Project Context", icon: "FileText", href: "/repos/:repoId/context" }`
     to the WORKSPACE group after Pull Requests (label text comes from
     `shell.nav.context`).
  2. `client/src/app/repos/[repoId]/context/page.tsx` (thin, renders
     `ProjectContextView`).
  3. `_components/ProjectContextView/` (+ `hooks/useProjectContextPage.ts`):
     reads `useProjectContext(repoId)`, selected document in the URL
     (`?doc=`, `useQueryParams`), first document selected on load, local
     filter; `AppShell` with crumb `<owner>/<repo> › Project Context`;
     loading / error / `clone_missing` / no-documents states (the empty state
     names the globs, no create button).
  4. `_components/DocListPane/`: heading "PROJECT CONTEXT", the globs, Refresh
     icon button (`refetch`), filter, list (file icon, path, `KindBadge`,
     "N tokens"), "showing first N" when `limited`, footer
     "● N documents · ≈ T tokens total · refreshed <age> ago"
     (`formatCompactTokens`, `formatAgeShort` from `dataUpdatedAt` with
     `useNow`, "●" `aria-hidden`).
  5. `_components/DocViewer/` (+ `hooks/useDocEditor.ts`): header (path,
     Preview / Edit toggle in a `fieldset`, "N tokens", "Used by N agents"),
     Preview = `MarkdownBody` of `useContextFile`; Edit = `Textarea` with an
     accessible name containing the path, the AC-37 warning, Save (disabled
     until the text differs) and Cancel (back to Preview, no request); Save via
     `useSaveContextFile`, error shown inline and the text kept; editor reset by
     `key={path}`.
  6. `client/README.md`: add the route to the UI route map.
  7. Tests: `ProjectContextView.test.tsx` (mocks `@/lib/hooks/context`; rows
     with "N tokens", filter "api", footer text under
     `vi.useFakeTimers({ toFake: ["Date"] })`, Refresh calls `refetch` and the
     age resets, limited note, empty state with globs and no "Add a spec file",
     clone-missing text, no new/folder/upload buttons, `NAV` has the context
     item); `DocViewer.test.tsx` (toggle, rendered body, used-by singular and
     plural, Save disabled before a change, Cancel sends nothing, warning in
     Edit, save success shows new tokens, save error keeps text).
- Module: client/context page
- Type: ui
- Skills to use: frontend-architecture, react-best-practices, react-testing-library, next-best-practices
- Owned paths: `client/src/vendor/ui/nav.ts`,
  `client/src/app/repos/[repoId]/context/**`, `client/README.md`
- Depends-on: T10
- Covers: AC-5, AC-6, AC-7, AC-8, AC-9, AC-29, AC-31, AC-32, AC-37, AC-38,
  NFR-6, EC-1, EC-17, EC-19, EC-20, EC-22
- Known gotchas: `page.tsx` is a thin entry; the view handles its own states
  (`client/AGENTS.md`). `relativeTime` without `now` logs
  `ENVIRONMENT_FALLBACK`; clamp to `now` (`client/INSIGHTS.md` 2026-11-28).
  Freeze `Date` only for relative-time tests (`client/INSIGHTS.md` Recurring
  Errors). A form editing a server record resets by `key`
  (`client/INSIGHTS.md` 2026-11-27). After a route folder is added,
  `.next/types` may be stale for `pnpm typecheck` until the dev server
  regenerates (`client/INSIGHTS.md` 2026-11-28) — report it, do not start the
  dev server. Read `client/src/vendor/ui/README.md` before touching `nav.ts`.
- Risk: medium
- UI states to handle: loading, error, `clone_missing`, no documents, list with
  selection, filtered to nothing, limited, preview, edit (pristine, dirty,
  saving, save error), document gone after Re-analyze (404 on save).
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes,
  including `ProjectContextView.test.tsx` and `DocViewer.test.tsx`.

#### T12 — Agent editor Context tab
- Action: `client/src/app/agents/[id]/_components/constants.ts`: add
  `{ key: "context", labelKey: "editor.tabs.context", icon: "FileText" }`
  after Skills. `AgentEditor.tsx`: render `ContextTab` for `tab === "context"`
  (keyed by agent). New `AgentEditor/_components/ContextTab/` (+
  `hooks/useAgentContextTab.ts`): reads `useActiveRepo()`,
  `useProjectContext(activeRepo.id)`, `useAgentContext(agentId)`; heading
  "Project context", "N of M attached" badge, filter, order hint,
  `ContextDocRows` from `buildDocRows` / `filterDocRows`; toggle, move and
  drag send the whole new list with `useSetAgentContext`; Preview opens
  `ContextPreviewDrawer` whose Attach uses the same toggle; empty state
  "No documents found" + hint + Refresh (`refetch`); footer
  "≈ T tokens per run", "A from this agent · S from skills" and the note, from
  `runTokenTotals`; when `T > SOFT_CAP_TOKENS` the total in `var(--crit)` and
  the red badge "over 4K soft cap" (text carries the state); nothing is
  blocked. `client/messages/en/agents.json`: `editor.tabs.context`. Test
  `ContextTab.test.tsx` (mocks the hooks; tab order Config, Skills, Context;
  rows with tokens; attached first in stored order; checking sends the list
  with the new path last; filter "SPECS/"; drawer Attach raises the counter;
  not-found row; footer 367 / 317 / 50 with no badge; badge at 4,001 and the
  PUT still sent; empty state with Refresh).
- Module: client/agents
- Type: ui
- Skills to use: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/app/agents/[id]/_components/constants.ts`,
  `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`,
  `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/**`,
  `client/messages/en/agents.json`
- Depends-on: T10
- Covers: AC-10, AC-12, AC-13, AC-14, AC-39, NFR-6, EC-6, EC-13, EC-21, EC-23
- Known gotchas: `agents/**` is in the Biome overrides baseline; do not add
  warnings (`client/INSIGHTS.md` 2026-11-27). A page without a repo id works
  on `useActiveRepo()` and waits for `ready` (`client/INSIGHTS.md`
  2026-11-28). A tab calls its data hooks itself (`client/INSIGHTS.md`
  2026-11-27). Do not put white text on a severity fill
  (`client/INSIGHTS.md` 2026-11-21). A `vi.mock` spy must come from
  `vi.hoisted` (`client/INSIGHTS.md` 2026-11-21).
- Risk: medium
- UI states to handle: loading, error, no active repo, no documents (empty
  state + Refresh), rows with missing paths, filtered to nothing, saving,
  save error (old list stays), under and over the soft cap.
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes,
  including `ContextTab.test.tsx` and the existing `AgentEditor.test.tsx`.

#### T13 — Skill editor Context tab
- Action: `client/src/app/skills/_components/constants.ts`: add
  `{ key: "context", labelKey: "editor.tabs.context", icon: "FileText" }`
  after Config. `SkillEditor.tsx`: render `SkillContextTab` for
  `tab === "context"`. New `client/src/app/skills/_components/SkillContextTab/`
  (+ `hooks/useSkillContextTab.ts`): heading "Project context to use",
  "N attached" badge, filter, note "Any agent using this skill inherits these
  documents.", compact `ContextDocRows` with the same ordering and filter,
  footer "≈ T tokens" (sum of attached documents found in the active repo),
  read-only "Serializes as" box (`## Project context` then the attached paths
  in order) only while at least one is attached, empty text
  "No project context attached to this skill." when nothing is listed;
  toggles/moves via `useSetSkillContext`; Preview opens
  `ContextPreviewDrawer`. `client/messages/en/skills.json`:
  `editor.tabs.context`. Test `SkillContextTab.test.tsx` (tab order Config,
  Context, Preview, Stats, Versions; rows; box present/absent; footer sum;
  empty text; eye-icon preview; check appends).
- Module: client/skills
- Type: ui
- Skills to use: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/app/skills/_components/constants.ts`,
  `client/src/app/skills/_components/SkillEditor/SkillEditor.tsx`,
  `client/src/app/skills/_components/SkillContextTab/**`,
  `client/messages/en/skills.json`
- Depends-on: T10
- Covers: AC-11, AC-12, AC-13, AC-39, EC-21
- Known gotchas: no value import from `@devdigest/shared`; skills constants
  are mirrored values (`client/src/app/skills/_components/constants.ts:44`,
  `client/INSIGHTS.md` 2026-11-27). `SkillPreview.tsx` belongs to T10: do not
  edit it here.
- Risk: low
- UI states to handle: loading, error, no active repo, no documents, nothing
  attached (no box), attached with missing rows, saving, save error.
- Acceptance: `cd client && pnpm typecheck && pnpm lint && pnpm test` passes,
  including `SkillContextTab.test.tsx` and the existing skills tests.

## Testing strategy
`/run-plan` records these as the baseline before the first task and re-runs
them after each wave:
- `server/`: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` (unit) ·
  `pnpm exec vitest run .it.test` (integration, Docker; each file starts its
  own disposable Postgres; needs the user's `pnpm db:generate` after T5).
- `reviewer-core/`: `npm run typecheck` · `npm run lint` · `npm test`; then
  `pnpm typecheck` and the unit lane in `server/`.
- `client/`: `pnpm typecheck` · `pnpm lint` · `pnpm test`.
- Shared contracts: `pnpm typecheck` in both `server/` and `client/`.
- No e2e flow is added (no AC needs a browser flow; `/run-plan` does not run
  e2e). AC-28 and the UI as a whole are checked by the user with the spec's
  Verification scenario through the `demo-video` skill on the branch, with
  every data-changing step (attach, Save, Run review) approved by the user
  first — never by an implementer against `:3000` / `:3001`.

## Risks & mitigations
- R-1: The spec file says `Status: draft`. The orchestrating session states it
  is approved; the user should confirm and have `spec-creator` set
  `Status: approved` before `/run-plan`.
- R-2: Migration generation is the user's (`pnpm db:generate` is not allowed
  to agents). T6, T7, T8, T9 integration tests wait for it; typecheck and unit
  lanes do not.
- R-3: NFR-1 (2,000 docs < 2 s) depends on `js-tiktoken` speed on the first
  load. Mitigation: the token cache (REC3) and a measured integration test; if
  the first uncached load is over 2 s, the test reports it and the user
  decides (no silent cap).
- R-4: Path traversal / symlink writes. Mitigation: one guarded writer (T3)
  that re-checks with `lstat` and realpath, temp file with `wx` + rename,
  membership in a fresh listing, and an integration test that plants a
  symlink and compares bytes. `security-reviewer` should read T3 and T8 before
  the PR (`pr-self-review` does).
- R-5: Prompt change for every run. Mitigation: byte-identical test for the
  empty case (T4) and the run-side "no attachments" test (T9).
- R-6: T14 adds its own `formatCompactTokens` because it runs before T10.
  Mitigation: both follow the same NFR-5 rule and both are tested; a later
  clean-up can point T14 at `@/lib/project-context`.
- R-7: The old `client/src/app/skills/_components/MarkdownBody/` folder stays
  until the user runs `git rm -r` on it (agents cannot delete tracked files).
- R-8: Fast toggles send whole lists; the single `UPDATE` makes each save
  atomic and the last one wins (EC-13), as the spec accepts.
- R-9: A future change to the agent or skill update path could start
  copying the whole row (e.g. a `...row` snapshot) and pull `context_paths`
  into versions. Mitigation: the T6/T7 integration tests assert that versions
  and `config_json` stay free of the field and that the version does not move.

## Out of scope
- Everything in the spec's Non-goals (new files, upload, rename, delete,
  commit/push, chunking/indexing, budgets, COVERAGE ring, skill counts on
  "Used by", PR-head reading, non-`.md` files, per-repo lists, versioning,
  per-document trace statuses).
- Moving `SkillsTab/hooks/useRowDrag.ts` to a shared place (T10 writes its own
  hook; promotion is a later clean-up).
- An e2e browser flow for the page.
- INSIGHTS entries: written by the main session at the end of the run with
  the `engineering-insights` skill, not by implementers.

## Commands for the user (expected during `/run-plan`)
- After T5: `cd server && pnpm db:generate` (writes one new migration file).
- Before using the feature locally: `cd server && pnpm db:migrate` (dev DB).
- After T10: `git rm -r client/src/app/skills/_components/MarkdownBody`.

## Red-flags check
- [x] Spec was ready (no open [NEEDS CLARIFICATION]); no requirement added, dropped or reworded — `Status: draft` flagged as R-1
- [x] No spec file created or edited
- [x] Execution mode chosen (or set by the user) with its reason, and the plan shaped for it
- [x] Every task has a `Covers:` line; every AC of the spec is covered by a task and a test
- [x] Dependencies form a DAG (no cycles)
- [x] Concurrent tasks have non-overlapping Owned paths
- [x] Each hotspot file (container, modules/index, mocks, shared + mirror, i18n) has one owner task — `container.ts` and `mocks.ts` are not touched; `modules/index.ts` → T8; shared + mirror → T1; `context.json` → T10, `runs.json` → T14, `agents.json` → T12, `skills.json` → T13
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts without an explicit callout (`trace.ts` additive, `platform.ts` `SpecFile` removal)
