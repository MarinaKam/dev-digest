# L05 homework: PR Why + Risk Brief — full requirements checklist

Single source of truth for every session and subagent working on this homework.
Built on 2026-12-06 from: the LMS homework text (L05 "Task" page), the five task
screenshots (`image.png` … `image (4).png`), the L05 theory and lab subtitles
(`L05. Теорія.sbv`, `L05. Лабораторна робота.sbv`), and a read-only inventory of
this repo at `2e56ef0` (main).

There is **no homework example video** for L05: the Task page has only the five
screenshots, and the "Lesson" page embeds a recorded Q&A session. The
screenshots are the visual reference. Neither lesson video mentions PR Brief;
every feature requirement below comes from the Task page and the screenshots.
The videos give the SDD process conventions (section 3).

Scope decision by the user (her words, 2026-12-06: "делаем все задания без
исключения и проверь все вложения"): **everything is built** — P1, P2 and P3.

Deadline (LMS): **23:45, 2026-12-06**.

## 1. What the feature is

A reviewer often opens someone else's PR "cold": not knowing why the change
exists, what is risky in it, or which file to start with. DevDigest already
answers parts of this: **Intent** (L03) explains the purpose, **Smart Diff**
(L03) sorts files by role, **Blast Radius** (L04) shows what else the change can
affect.

The homework gathers these into one **PR Brief** card on the PR **Overview**
tab and adds two model-written parts:

- **Risk areas** — concrete risks of this PR, each tied to a file;
- **Review focus** — which lines to start the review with, and why.

The model is called **exactly once** and receives already computed facts:
intent, blast radius summary (+ caller files), diff statistics (files with
additions/deletions and Smart Diff roles), the PR description, the linked issue
and the attached specs. **It never reads the diff code (hunk bodies).** The
result is validated, path-checked, cached in `pr_brief` with the commit SHA, and
served from the cache on reload.

**The process is the main point of the lesson.** The feature goes through the
SDD pipeline from the lab: `spec-creator` → `implementation-planner` →
`run-plan` → `plan-verifier`. The user answers clarifications and reviews the
artifacts; the spec and the plan are **not written by hand**.

## 2. Acceptance criteria (LMS text, verbatim meaning)

### User stories (LMS "Як юзер я можу")

- [ ] US1 Open a PR, and on the Overview tab see a **PR Brief** block with a **Generate brief** button while there is no brief yet.
- [ ] US2 Click Generate brief, wait for generation, and see the brief: a short summary of what the PR does and why, Risk areas and Review focus, with the **Intent** and **Blast radius** blocks next to it (if the fork has them).
- [ ] US3 In Risk areas, see each risk with a title and the file it concerns.
- [ ] US4 In Review focus, see a list `file:line — why it matters`, and click an item to land on the **Files changed** tab at that file.
- [ ] US5 Reload the page and immediately see the same brief, with no new generation.
- [ ] US6 Click a **refresh** button to generate the brief again.

### P1 — blocks acceptance (all must be visible in the demo video)

- [ ] P1.1 The Overview tab has a **PR Brief** block; while there is no brief, a **Generate brief** button is visible.
- [ ] P1.2 After generation: a **summary** (what the PR does and why), **Risk areas** and **Review focus** are visible. If the fork has Intent and Blast radius, they stand in the brief next to it; if not, the brief is generated without them and **states plainly which data is missing**.
- [ ] P1.3 Every risk has a **title and a file**; every Review focus item has **`file:line` and a reason**.
- [ ] P1.4 Every file in Risk areas and Review focus **really is in this PR or in the Blast radius map** (if there is one) — no invented paths.
- [ ] P1.5 Clicking a Review focus item opens the **Files changed** tab **on that file**.
- [ ] P1.6 After a page reload the brief appears **at once, without a new generation**, and the **refresh button generates it again**.
- [ ] P1.7 The PR contains **`spec.md` and `plan.md` created by the `spec-creator` and `implementation-planner` agents**.
- [ ] P1.8 There is an **open PR with an implementation description and a demo video** (1–3 min).

### P2 — mentor comments, do not block

- [ ] P2.1 `spec.md` and `plan.md` are **committed before the feature code**.
- [ ] P2.2 The PR description has a short **cross-model review** note: which model reviewed the plan and what it found.
- [ ] P2.3 The final **`plan-verifier` report** is attached to the PR and has **no open requirements**.
- [ ] P2.4 Brief generation is **exactly one model call**, and this is **visible in a trace or the logs**.
- [ ] P2.5 The call input **does not exceed the budget from the spec**, and **diff hunk bodies never reach the model**.
- [ ] P2.6 The model response **passes contract validation**; `summary` and `review_focus` are added to **both copies of `brief.ts`**.
- [ ] P2.7 The model comes from the **`risk_brief` setting**, not hard-coded.
- [ ] P2.8 The cache is **bound to the SHA**: after a new commit in the PR the brief is **marked stale or regenerated**.
- [ ] P2.9 Clicking a Review focus item **scrolls the diff to the exact line**.

### P3 — wishes (the user asked to build all of them)

- [ ] P3.1 A **banner on top with the verdict and PR score of the latest review**, as in the screenshot (`VerdictBanner` already exists).
- [ ] P3.2 A risk **expands to show its explanation** (`explanation`).
- [ ] P3.3 Clicking a **risk** also leads to its file on Files changed.
- [ ] P3.4 If the file is not in this PR's diff, a short message **"File not in this PR's diff"** appears.
- [ ] P3.5 While the brief is generating, a **skeleton** is shown instead of empty space.
- [ ] P3.6 Block labels are **not hard-coded** in the component but come from `client/messages/en/brief.json`.
- [ ] P3.7 The **`workflow-retro` result and the run's cost report** are added to the PR.

### Process requirements (LMS "Можлива реалізація")

- [ ] PR.1 Attach the relevant documents to the reviewer through **Project Context Folder** before running the pipeline (and at least one spec for the test PR, to see how the brief uses it).
- [ ] PR.2 Run **`spec-creator`**. Review goals, non-goals, EARS criteria and **where each input comes from (provenance)**. Fix the **model input budget in the spec together with its unit** (e.g. 8 000 tokens).
- [ ] PR.3 Pass `spec.md` to **`implementation-planner`**. Give the finished `plan.md` to a **model of another family** for review (cross-model review) and keep a short note of what it found.
- [ ] PR.4 **Commit `spec.md` and `plan.md` before any code.**
- [ ] PR.5 Code through **`run-plan`** (in a fresh session).
- [ ] PR.6 Before merge run **`plan-verifier`**; optionally `workflow-retro` and the cost report (built: P3.7).

### Implementation outline (LMS "Потім код — через run-plan")

- [ ] IM.1 Module **`brief/`**. `GET /pulls/:id/brief` returns the brief from the cache; `POST /pulls/:id/brief` generates a new one.
- [ ] IM.2 The server assembles the input: intent, blast radius summary, diff statistics, PR description, linked issue, attached specs. **Hunk bodies are not sent.**
- [ ] IM.3 **One model call**: `completeStructured` with the schema `{ summary, risks[], review_focus[] }`, model from the `risk_brief` setting.
- [ ] IM.4 **Response check**: after the call, drop risks and review focus items whose files are neither in the PR nor in the blast radius map (if present). The model must not invent paths.
- [ ] IM.5 **Cache**: save the result in `pr_brief` together with the commit SHA (**inside the JSON** — the table has only `pr_id` and `json`). Re-opening the same PR state reads the cache and does not call the model.
- [ ] IM.6 **Overview**: Generate brief button, summary, Intent, Blast radius, Risk areas, Review focus. Clicking a Review focus item switches the page to **`?tab=diff`** and opens the file.
- [ ] IM.7 Contract: add `summary` and `review_focus[{ file, line, reason }]` to `PrBrief` in **both** `brief.ts` copies, as was done with `SmartDiffRole` in L03.

### Test PR (LMS "Тестовий PR")

- Prefer a PR where the fork's Intent (L03) and Blast Radius (L04) already work, so the brief has facts to collect. Without them the brief must still work, on fewer facts.
- Good if the PR touches something risky: config, a new dependency in `package.json`, a shared helper, or a migration.
- Attach at least one spec to the reviewer via Project Context Folder to see how the brief uses it.

## 3. SDD process conventions (lesson videos)

From the theory and lab subtitles (timestamps m:ss):

- Spec file `YYYY-MM-DD-<kebab-feature>.md`, Spec ID `SPEC-YYYY-MM-DD-<kebab-feature>` in the header (lab 11:49–13:06). Cross-module specs live in top-level `specs/` (lab 5:42–6:17); module specs in `<module>/specs/`. Theory (24:57–25:17) suggests splitting client and server specs.
- A spec holds problem/why, motivation, user stories, EARS acceptance criteria, NEEDS CLARIFICATION resolved while writing (theory 41:12–41:55); contracts are allowed, **implementation code is not** (theory 42:10–42:27).
- The lab removed the Provenance section from the spec-creator template (lab 12:06–12:11); **this homework requires provenance of each input**, so the spec-creator brief must ask for it explicitly.
- EARS forms: ubiquitous, event-driven, state-driven, unwanted behaviour, optional (theory 39:09–40:03).
- The user reviews the spec and sets status `approved` before planning (lab 31:33–33:01).
- Plan in `docs/plans/<feature>.md` (lab 8:04, 35:54). Run the plan with `run-plan` in a **new chat** (lab 18:07–18:18, 39:23–39:42).
- `plan-verifier` takes the spec and confirms every requirement is covered (lab 1:38–1:50).
- Cross-validation should be done in a fresh chat (lab 12:34–12:53); no model is named.
- `workflow-retro` is manual, writes to `docs/retros/ledger.md` (lab 33:40–37:48).
- Spec versioning: keep the spec in the repo next to the code; if the spec was wrong, change the spec first, then the code, with a changelog entry (theory 24:07–26:39).

## 4. Demo video script (LMS "Як перевірити")

1. Open the test PR → **Overview** tab → show the **Generate brief** button and click it.
2. Show the finished brief: **summary**, **Risk areas** and **Review focus**, plus **Intent** and **Blast radius**.
3. Click a **Review focus** item → **Files changed** opens on that file (and scrolls to the line, P2.9).
4. **Reload the page** → the brief is there at once, with no new generation.
5. Briefly show in the PR: **`spec.md`, `plan.md` and the `plan-verifier` report**.
6. Say in one sentence **why the model gets ready facts and not the diff code**.

Additional states worth showing because P2/P3 are built: the skeleton while
generating (P3.5), a risk expanded with its explanation (P3.2), a risk click to
the diff (P3.3), the refresh button regenerating (P1.6), the stale marker after
a new commit (P2.8), the "File not in this PR's diff" message (P3.4), the
missing-data note when Intent or Blast is absent (P1.2).

## 5. The UI: screenshots vs LMS text

Screenshots 1 and 3–4: Overview of `acme/payments-api #482 "Add rate limiting to
public API endpoints"`. Screenshot 2 and 5: Files changed after a Review focus
click. Screenshots 3–5 have red frames marking the parts the task is about.

| Element | Screenshot | LMS text | Required level |
|---|---|---|---|
| Section label **"PR BRIEF"** with a document icon, above everything | shot 1, 3 | "блок PR Brief" | P1 |
| **Banner**: red ⊗ icon, **"Request changes"**, chip **"6 findings · 2 blockers"**, info ⓘ icon, **refresh ↻ icon** top-right, **PR score ring "61"** with "PR SCORE", cost line **"$ $0.014 8.2K→1.3K"** | shot 1, 3 (framed red in shot 3) | banner with verdict + score = P3; the **summary text under it** is required | summary P1, banner P3.1 |
| Summary text under the verdict: "Solid middleware approach, but a Stripe secret key is committed in plaintext and the user-list endpoint introduces an N+1 query under the new limiter. Two blockers before merge." | shot 1, 3 | "короткий підсумок, що робить PR і навіщо" | P1 |
| **Intent** card (left column): italic quoted intent, **IN SCOPE** (green ✓) / **OUT OF SCOPE** (grey ✕) lists | shot 1, 3, 4 | ready block from L03, "лише поставити поруч" | P1 (if present) |
| **RISK AREAS** (inside the left column, under Intent, separated by a rule): each risk a bordered row — kind icon coloured by severity (red shield "Auth surface touched", orange package "New dependency: ioredis", grey lightning "Adds Redis round-trip per request"), title, blue mono **`file:line-range`** (`src/middleware/ratelimit.ts:12-18`, `package.json:34`, `src/middleware/ratelimit.ts:40-52`), and a **chevron ⌄** to expand | shot 1, 3, 4 (framed) | each risk has title + file; icon colour = severity; expand = P3 | P1 / P3.2 |
| **BLAST RADIUS** card (right column): "2 symbols · 14 callers · 3 endpoints · 1 cron", Tree/Graph toggle, symbol tree with callers `file:line`, endpoint chips, cron chip, **Prior PRs touching these files 3** accordion | shot 1, 3, 4 | ready block from L04; Prior PRs is P3 of L04 and **not needed for the brief** | P1 (if present) |
| **REVIEW FOCUS — READ THESE FIRST** with a count badge **"4"**, full width under both columns; items `▸ src/config.ts:12 — live Stripe key (sk_live_...) committed in plaintext`, `src/api/public/webhooks.ts:61 — request callback_url forwards the account token to a caller-controlled URL`, `src/middleware/ratelimit.ts:52 — 429 branch omits the Retry-After header the PR scope promises`, `src/api/users.ts:46 — N+1 query — one posts lookup per user, hit harder under the new limiter`; `file:line` in blue mono, reason in normal text, in reading order | shot 1, 3, 4 (framed) | "список файл:рядок — причина у тому порядку, в якому варто читати. Клік веде на Files changed" | P1 |
| **Files changed after a click**: the tab is active, the page scrolled to the clicked file `src/api/public/webhooks.ts`, the file card **highlighted with a blue border**, the target line range visible (finding at "line 61-74" expanded inline) | shot 5 | "Клік на пункт Review focus перемикає сторінку на ?tab=diff і відкриває потрібний файл"; line scroll P2.9 | P1.5 / P2.9 |
| Files changed header "REVIEWER-ORDERED DIFF", "9 files · +247 -38", Smart order / Original order, role groups Core logic / Wiring / Boilerplate | shot 2 | existing Smart Diff (L03) | existing |
| Generate brief button, skeleton, stale marker, "File not in this PR's diff", missing-data note | not shown | text only | P1 / P3 / P2 |

"Making it as pretty as the screenshot is not required: a simple list also counts." (LMS)

## 6. Model call and data shapes (LMS text)

- `llm.completeStructured({ model, schema, schemaName, messages })` validates the answer against the Zod schema and re-asks the model if the JSON does not fit.
- Output schema: `{ summary, risks[], review_focus[] }`; `Risk` = `{ kind, title, explanation, severity: high | medium | low, file_refs[] }`; `review_focus` item = `{ file, line, reason }`.
- Model: `resolveFeatureModel(container, workspaceId, 'risk_brief')` (`server/src/modules/settings/feature-models.ts`); Settings already lists **Risk Brief (`risk_brief`)**.
- Cache: `pr_brief(pr_id, json)`; the commit SHA lives **inside the JSON**.
- Input budget: fixed in the spec **with its unit** (LMS example: 8 000 tokens).

## 7. Repo facts that shape the implementation (read-only inventory, 2026-12-06, `2e56ef0`)

Contracts and tables
- `server/src/vendor/shared/contracts/brief.ts` and the client copy are byte-identical. `Intent` :9-13, `BlastRadius` :103-113, `RiskSeverity` :117, `Risk` :120-126 (`file_refs: string[]`, no line field), `Risks` :129-131, `SmartDiffRole` :135, `PrBrief` :170-175 = `{ intent, blast, risks, history }`. `PrBrief` is exported from the barrel (`vendor/shared/index.ts:20`) and used nowhere.
- `pr_brief`: `server/src/db/schema/reviews.ts:60-65` — `pr_id` uuid PK (FK `pull_requests.id`, cascade), `json` jsonb not null; no SHA/timestamp/cost columns. Created in `0000_init.sql:211`. Nothing reads or writes it.
- `pr_intent`: `reviews.ts:49-58`; `getIntent(prId)` facade `server/src/modules/reviews/repository.ts:149`, impl `repository/pull.repo.ts:64-74`, reached as `container.reviewRepo.getIntent`.

Facts sources
- Blast: `GET /pulls/:id/blast` (`modules/blast/routes.ts:16`), `BlastService.get(workspaceId, prId, log)` (`blast/service.ts:27`), no model call; `blastSummary` (`blast/helpers.ts:94`) gives "N symbols · N callers · N endpoints · N crons"; caller files are `downstream[].callers[].file/.line`. Errors degrade to `read_error`. `pr_files` is filled only when the PR detail is fetched (server/INSIGHTS.md:71).
- PR detail: `GET /pulls/:id` (`pulls/routes.ts:33`, `pulls/service.ts:89`). `PrDetail` (`vendor/shared/contracts/platform.ts:256-261`): `head_sha`, `body`, `files[]` {`path`, `additions`, `deletions`, `patch`}, `linked_issue` {`number`, `title`, `body`, `state`} (nullish). **`linked_issue` is resolved only on the live GitHub path** (`adapters/github/octokit.ts:91,118`); the stored copy has none. Intent stores its own resolved linked sources in `pr_intent.context`.
- Smart Diff roles: `classifyFile(path)` (`modules/smart-diff/helpers.ts:12`).
- Attached specs: **specs attach to an agent (and its skills), not to a PR** — `agents.context_paths` (`db/schema/agents.ts:35`), `AgentsRepository.promptContextPaths(workspaceId, agentId)` (`agents/repository.ts:280`), `loadProjectContext(deps)` (`reviews/project-context.ts:41`) returns `{ specs, specsRead, missing, tokens }`, reads from the clone with `readCloneDocStrict`, counts with `container.tokenizer`. Specs are wrapped untrusted by reviewer-core `renderProjectContext` / `wrapUntrusted`.

Model call
- `LLMProvider.completeStructured` (`vendor/shared/adapters.ts:134`); `StructuredResult` has `data`, `model`, `tokensIn`, `tokensOut`, `costUsd`, `attempts`. No direct call in `modules/reviews/`; the pattern to copy is `modules/intent/service.ts:198-215` (60 s timeout, redacted `ExternalServiceError`, pino usage log :223-239). Direct callers need their own English-output rule (server/INSIGHTS.md:72). `cost_usd`: null ≠ 0, write `?? null` (server/INSIGHTS.md:41).
- `resolveFeatureModel` (`settings/feature-models.ts:48`) has no callers; modules must not import a sibling module (`lint:arch`), so they use `container.featureModelOverride(ws, id)` + `FEATURE_MODELS` fallback as `intent/service.ts:169-175` does. `risk_brief` default: `openai` / `gpt-4.1` (`platform.ts:58-64`).
- "Exactly one call" must be visible: `completeStructured` re-asks on invalid JSON (`attempts`), so the trace/log must record attempts; intent's `onboarding/service.ts:182` sets `maxRetries: 0`.

Module layout and registration
- Copy `modules/blast/` (constants, helpers, repository, routes, service, types) and `modules/intent/` (prompt.ts, run-log.ts, in-flight de-dup, `POST …/recompute` with `rateLimit` 10/min). Register in `server/src/modules/index.ts` (comment :28 already plans a "brief" module).

Client
- Overview: `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx:80` → `OverviewTab/OverviewTab.tsx:17` (row `IntentCard` + `BlastRadiusCard`, then the PR description).
- Tabs: `PrDetailView/constants.ts` (`TAB_PARAM = "tab"`), `hooks/usePrDetail.ts:49-50`, tabs `overview | findings | diff` (`PrDetailHeader/constants.ts:4-8`). `useQueryParams().set` (`client/src/lib/query-params.ts:13-29`) changes **one key per `router.replace`** — two calls in a row overwrite each other; a multi-key setter is needed for `tab` + file + line.
- Diff tab: `DiffTab/DiffTab.tsx:32`, only `?order=original`. `DiffViewer` → `SmartDiffGroup` / `FileCard` → `CodeLine` (`client/src/components/diff-viewer/`). **No element ids, no data-path/line, no scroll, no file/line param.** `FileCard` open state is local (auto-open ≤200 changed lines); `SmartDiffGroup` `docs`/`boilerplate` start closed. Parsed lines carry `newNo` / `oldNo`. Scroll patterns: `ReviewRunAccordion.tsx:58`, `TourToc.tsx:18`; sticky header `var(--pr-header-h)` (client/INSIGHTS.md:63).
- `IntentCard` hook `lib/hooks/intent.ts` uses `retry: false`, `staleTime: Infinity` because the GET can cost money (client/INSIGHTS.md:92).
- `VerdictBanner` (`_components/VerdictBanner/VerdictBanner.tsx:12-23`): props `verdict, summary, score, findingsCount, blockers, agentName?, costUsd?, tokensIn?, tokensOut?`; used only in `ReviewRunAccordion.tsx:122`.
- `client/messages/en/brief.json`: `block.{intent, blast, risks, history}`, `noRisks`, `noHistory`, `overlap`, `unavailable`, `unavailableHint`, `why.*`; unused. next-intl loads every `messages/en/*.json` as a namespace (`client/src/i18n/request.ts:16-29`).
- Client imports from `@devdigest/shared` are `import type` only; runtime values are mirrored (client/INSIGHTS.md:27).

Specs and plans
- `specs/README.md`: `YYYY-MM-DD-<kebab>.md`, `SPEC-YYYY-MM-DD-<kebab>`, `AC-n`, status `draft → approved → implemented`; latest `specs/2026-12-06-project-context.md`, `specs/2026-12-06-onboarding-generator.md`.
- `docs/plans/<feature>.md`, optional `docs/plans/<feature>/` folder (this file).
- Cross-model reviewer available locally: `codex` CLI (`~/.local/bin/codex`, OpenAI family).

## 8. Decisions (filled in by the user before planning)

| # | Question | Recommendation | Decision |
|---|---|---|---|
| D1 | Specs attach to an agent, not to a PR. Whose specs go into the brief input? | | Decided: the de-duplicated union of the context paths of the workspace's enabled agents and of their enabled skills, read from the clone. Recorded in spec AC-13 and Provenance ("Attached specs"), plan REC4 and D-plan-8 |
| D2 | `linked_issue` exists only on the live GitHub path. Where does the brief get it? | | Decided: from the refreshed PR detail at generation; `linked_issue` goes into `missing` only when the PR body has a `#N` reference and no issue came back. Recorded in plan Q2, spec AC-12 and Provenance ("Linked issue") |
| D3 | One cross-module spec in `specs/`, or split server/client specs? | | Decided: one spec in top-level `specs/`: `specs/2026-12-06-pr-brief.md` (SPEC-2026-12-06-pr-brief). Recorded in the plan header ("Spec:") |
| D4 | Input budget value, unit and trimming order | | Decided: 8 000 tokens (server tokenizer), trimmed in order: specs largest first, linked issue body, PR description, blast caller list, per-file lines of boilerplate/docs/tests. Recorded in spec NFR-1 and AC-14, plan `brief/constants.ts` and `fitBriefToBudget` |
| D5 | After a new commit: mark stale or regenerate automatically? | | Decided: mark stale, no automatic regeneration. Recorded in spec AC-25 and Non-goals, plan D-plan-2 |
| D6 | How "exactly one call" is made visible (trace/log) and retries | | Decided: one `brief: generated` / `brief: failed` log record per generation (with `attempts`, `tokens_in`, `tokens_out`, `input_tokens`); `maxRetries: 0` and `transportRetries: 0`. Recorded in spec AC-16, AC-20 and NFR-5, plan T7 |
| D7 | Risk `file_refs` format (the screenshot shows `file:line-range`) | | Decided: `path[:start[-end]]` (1-based, new-file lines). Recorded in spec Contracts ("Unchanged") and AC-32 |
| D8 | Cross-model reviewer for plan.md | | Decided (2026-12-06): Codex reviews `docs/plans/pr-brief.md` after the PR is opened, run by the user in a separate session; its findings go as a 2–3 line note into the PR description |
| D9 | Test PR for the demo | | Decided (2026-12-06): a new test PR with a small risky change and one spec attached through an enabled agent's context path, prepared by the session; the user approves it before the push and before the paid Generate |
