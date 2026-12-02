# L04 homework: Blast Radius — full requirements checklist

Single source of truth for every session and subagent working on this homework.
Built on 2026-12-01 from: the LMS homework text, the homework example video
(`hw-4.mp4`, 7:45: speech transcript + 93 frames, one every 5 s), the design
bundle (`blast.jsx`, `HistoryAccordion`, mock `BLAST` / `HISTORY`), the task
screenshots, and a read-only inventory of this repo.

Re-checked on 2026-12-01 by an independent agent against the task text, the
transcript, 16 scene-change frames, 35 fixed frames and the cited code; its 27
corrections are applied below.

Scope decision by the user (her words, 2026-12-01: "делаем все что не
обязательно все равно делаем"): **everything is built** — P1, P2 and P3, including
Graph view and Prior PRs. The MCP tool was a stub after the lab
(`mcp-server/src/tools/get-blast-radius.ts` returns `not_implemented`) and is
implemented here.

## 1. What the feature is

For a PR, show what else in the repository the diff can affect:

- symbols declared in the changed files;
- who imports or calls them (`file:line`);
- HTTP endpoints and crons that depend on the changed code.

Data is already computed by `repo-intel` at clone time. The feature reads the
index (`container.repoIntel.getBlastRadius(repoId, changedFiles)`), never
re-parses the repo, never calls an LLM.

Two deliverables: the **Blast radius block on the PR Overview tab**, and the
**`get_blast_radius` tool in `devdigest-mcp`** returning the same map.

## 2. Acceptance criteria (LMS text, verbatim meaning)

### P1 — blocks acceptance (all must be visible in the demo video)

- [ ] P1.1 The PR page Overview tab has a **Blast radius** block.
- [ ] P1.2 A summary at the top: number of changed symbols, callers, endpoints, crons.
- [ ] P1.3 Under each changed symbol: its callers as `file:line`, and under them the endpoints that depend on that symbol.
- [ ] P1.4 On a test PR that changes a shared helper, the map shows **≥ 2 real callers and ≥ 1 HTTP endpoint**.
- [ ] P1.5 Clicking `file:line` opens **exactly that line on GitHub** (`githubBlobUrl(repoFullName, sha, file, line)`; caller files are outside the diff, so the link goes to GitHub, not to the diff).
- [ ] P1.6 No callers → a clear text instead of an empty screen. Incomplete index → a separate badge **with the reason**.
- [ ] P1.7 `get_blast_radius` in `devdigest-mcp` is a working tool, not the lab stub; asked in Claude Code, it returns **the same map** as the block (the tool calls the route).
- [ ] P1.8 An open PR in the fork with an implementation description and a 1–3 min demo video.

### P2 — mentor comments, do not block

- [ ] P2.1 Logs of the request show the ready index being read, not the repo re-parsed (AST and import graph not rebuilt).
- [ ] P2.2 The route response is validated by the `BlastRadius` contract.
- [ ] P2.3 Mapping the flat `callers` list into grouped `downstream` is covered by a unit test.
- [ ] P2.4 The main scenario makes no LLM call (an optional text summary = exactly one call, and the feature works without it).
- [ ] P2.5 The file that declares a symbol is not among its own callers.
- [ ] P2.6 Limits (20 callers per symbol, BFS depth 2) come from `server/src/modules/repo-intel/constants.ts`, not hard-coded in the component.
- [ ] P2.7 `degraded` and `reason` from the facade reach the UI.
- [ ] P2.8 `get_blast_radius` follows the lab rules: short "when to call" description, clear argument schema, compact response, useful error for an unknown PR, `readOnlyHint: true`.
- [ ] P2.9 The PR description says which subagent did what.

### P3 — wishes (the user asked to build all of them)

- [ ] P3.1 Symbols collapse/expand as a tree (screenshot / design `BlastRadiusTree`).
- [ ] P3.2 A second view — graph — with a Tree / Graph switch (`view.tree`, `view.graph` keys exist).
- [ ] P3.3 "Prior PRs touching these files" block (`PrHistory` schema exists in `brief.ts`; no data source in the starter).
- [ ] P3.4 Crons shown separately from HTTP endpoints.
- [ ] P3.5 Symbols sorted by `rank`, most important on top.
- [ ] P3.6 Next to the incomplete-index badge, a button calling `POST /repos/:id/resync`.
- [ ] P3.7 UI labels come from `client/messages/en/blast.json` (keys like `stat.callers`, `noDownstream`), not hard-coded.

### Process requirements (LMS text)

- [ ] Built through the L03 pipeline: **planner → implementer → (architecture-reviewer ∥ plan-verifier)**; the PR description briefly says which subagent did what.
- [ ] Server: new module `server/src/modules/blast/` and route `GET /pulls/:id/blast`: take the PR's changed files, call `repoIntel.getBlastRadius` once, map to `BlastRadius`.
- [ ] Mapping: group flat `callers` by `viaSymbol` → `downstream`; endpoints and crons per group from `factsByFile` of that group's caller files; `summary` is a string built from numbers, no model.
- [ ] Honest degradation: `degraded: true` + reason passed through to the response.
- [ ] Client: new hook next to the others in `client/src/lib/hooks/`; block on `_components/OverviewTab/OverviewTab.tsx`.
- [ ] MCP: replace the stub with a call to the same `GET /pulls/:id/blast`; nothing new computed in the tool; `readOnlyHint: true`.

### Test PR (LMS "Тестовий PR")

- Any PR works, but it must change an **exported function imported by ≥ 2
  other files**, so the map has something to show. In DevDigest itself:
  something from `server/src/modules/reviews/helpers.ts` or
  `client/src/components/diff-viewer/helpers.ts`.
- Before recording, `GET /repos/<repoId>/index-state` must return
  `status: full` (`curl http://localhost:3001/repos/<repoId>/index-state`;
  the user runs it — agents do not touch :3001). `repoId` is in the PR URL
  `/repos/<repoId>/pulls/<number>`.
- `partial` or `degraded` is also a working scenario and is shown separately
  (P1.6).
- The LMS warns the fork has changed since L01: search our own code first.
  Example: Overview already renders `IntentCard` plus the description
  (`OverviewTab.tsx:17`), not "only the description" as the text says.

## 3. Demo video script (LMS "Як перевірити" + what the example video shows)

1. Test PR → Overview → Blast radius → summary at the top: symbols, callers, endpoints, crons.
2. Under a changed symbol: its callers `file:line` and the endpoints under them.
3. Open one or two callers in the code: they really use the changed function (not its own dependencies).
4. Click `file:line` → that line opens on GitHub.
5. Show the no-callers state and the incomplete-index state.
6. In Claude Code ask for the impact map of the same PR → matches the block.
7. One sentence: why the map calls no model and does not re-parse the repo.

The example video (7:45, lab + homework together) additionally shows:

- **MCP Inspector** → Connect → Tools: **5 tools**, each with a description and a READ-ONLY badge where applicable; `get_blast_radius` executed with the PR and the repo id, JSON scrolled (answered in 1112 ms). In this repo: `pnpm inspect` in `mcp-server/` (`package.json:13`).
- The other 4 tools (list_agents → run_agent_on_pr incl. the ambiguous-PR error → get_findings with/without all_runs → get_conventions) are the **lab** demo: at 4:44 the speaker says "це все, що треба продемонструвати у лабораторній роботі". Not part of the homework video.
- The Overview block, Prior PRs expanded, then the Graph view with hover highlighting.

Homework video = **1–3 min**: LMS steps 1–7 + the `get_blast_radius` call (Inspector optional). The example video does **not** show LMS steps 3, 4, 5, 6, 7 (callers opened in code, GitHub click, empty and incomplete-index states, the Claude Code request, the one-sentence explanation); they are still required (P1.5–P1.7). The Inspector does not replace the Claude Code request.

## 4. What the example video shows, by timecode

| Time | Screen | Content |
|---|---|---|
| 0:00–0:40 | MCP Inspector v2.10.1 | server `devdigest`, STDIO `npx tsx …`, Connect, Tools tab: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` (no `devdigest_` prefix) |
| 0:50–1:25 | Inspector | `list_agents` (READ-ONLY): `{agents:[{id,name,description,model,enabled}]}` |
| 1:30–2:30 | Inspector | `run_agent_on_pr` (no READ-ONLY badge; args `pr_id`*, `repo`, `agent_id`* "Agent ID from list_agents, e.g. 'agent-456'"): `pr_id`=18 without repo → Tool Error `2 PRs match number #18: … Pass \`repo\` to narrow it down, or use one of the pr_id values above.`; with repo id → 33 s, `{verdict, summary, score, findings[]}` |
| 1:35, 2:00, 2:50, 3:40 | DevDigest PR #18 Overview | Blast radius block (see §5), copying the repo UUID from the URL |
| 2:45–3:20 | Inspector | `get_findings` (READ-ONLY), `all_runs` checkbox; `{reviews:[{review_id, agent_id, agent_name, run_id, verdict, summary, score, model, created_at, findings}]}`; total 10 → 5 without all_runs |
| 3:25–4:10 | Inspector | `get_conventions` (READ-ONLY) "Get accepted coding conventions for a repository.", `repo_id`* "Repository ID, e.g. 'repo-789'" → `{conventions:[{rule, confidence}]}` |
| 4:15–4:50 | Inspector | `get_blast_radius` (READ-ONLY), see §6 |
| 4:55–5:20 | DevDigest | Overview → Files changed (`lib/demo/pricing/pricing.ts +25 −11`) → Agent runs → Overview; the map is the same before and after a new review run (Agent runs 8 → 10). Speech says it is "computed alongside the agent runs"; cached per run vs computed on request is our decision (D1) |
| 5:55–7:40 | DevDigest | Prior PRs expanded: `#17 demo: pricing module for the Blast Radius demo` · `today`; stays expanded to the end |
| 6:30–7:35 | DevDigest | `Graph` button → full-screen modal graph, hover highlighting (see §5) |
| 7:40 | DevDigest | modal closed, Overview |

Speech highlights (Ukrainian, whisper transcript): "demonstrate the MCP server, I recommend MCP Inspector"; "5 tools"; "the blast radius section shows how dangerous it is to merge"; "accordion with the predecessors of this PR"; "the graph is optional".

## 5. The UI: video vs design vs LMS text

**Placement.** Video: `BLAST RADIUS` card in the right column, `INTENT` card on the left, same height, below the PR brief/verdict, above `DESCRIPTION`. Design (`BriefCard`): the same 2-column grid, Intent + Risk areas left, Blast radius + Prior PRs right. LMS text: block on the Overview tab.

**Header / summary.**
- Video: a chip row `2 symbols` `5 callers` (grey) `4 endpoints` (accent) `2 cron/jobs` (amber) + a second muted line `2 symbols · 5 callers · 4 endpoints · 2 crons` (the route's `summary` string) + a `Graph` button on the right.
- Design: icon + bold number + label (`Code` symbols, `CornerDownRight` callers, `Globe` endpoints, `Clock` cron) + a `tree | graph` segmented toggle.
- `blast.json`: `stat.crons` = "cron/jobs" (matches the video chip).

**Tree.**
- Video: one row per symbol: `▸`, icon, bold mono name (no `()`), right-aligned `N callers`; all collapsed; expanded state never shown.
- Design: first symbol open by default; expanded = callers as `↳ file:line` mono links with tree lines, then endpoint chips (Globe, accent) and cron chips (Clock, warn) in separate rows; symbol shown as `name()`.
- LMS screenshot (simple variant): card per symbol, `N caller(s)` badge, rows `file:line` left + caller name right.

**Graph.**
- Video: `Graph` button opens a **full-screen modal**, 4 columns with counted headers `2 SYMBOLS` (purple) · `5 CALLERS` (grey) · `4 ENDPOINTS` (green) · `2 CRONS` (amber); symbol nodes `name()`, caller nodes name + `basename:line`, endpoint `METHOD /path`, cron raw expression; bezier edges; legend `Changed symbol` / `Caller` / `Endpoint` / `Cron / job`; hover a symbol → its downstream highlighted, the rest dimmed; hover an endpoint/cron → its upstream path; native tooltips: symbol `name (kind) — path`, caller `name — path:line`, endpoint/cron = its label. Hover dims only for symbol, endpoint and cron nodes; hovering a caller shows its tooltip with no dimming. Unhovered edges grey, highlighted purple; a cron edge runs from the caller straight to the cron column, through the endpoint column. The modal opens blank for a moment (legend and × only), closes with × top right, and the URL does not change.
- Design: inline SVG inside the card (symbol → callers → endpoints), legend `changed symbol / callers / endpoints affected`, toggle Tree/Graph.
- LMS text: Tree / Graph switch.

**Prior PRs.**
- Video: footer accordion: leading history icon, `Prior PRs touching these files`, count + chevron on the right (`1 ▾` closed, `1 ▲` open); rows `#17 title` + relative date `today`.
- Design (`HistoryAccordion`): collapsed by default, rows: `#pr_number` title, avatar + author · merged_at, notes (markdown); data `{pr_number, title, merged_at, author, files_overlap, notes}` = `PrHistoryItem`.
- Video data source (from the MCP JSON): **DevDigest's own PRs table**, `{id, number, title, openedAt, status: "merged"}` — not GitHub.

**States.** Neither the video nor the design shows the empty or degraded state; the LMS text requires both (P1.6) and a resync button (P3.6). `blast.json` has `noDownstream` ("{count} changed symbol(s), no downstream callers found.") and `graph.empty`; `brief.json` has `block.history` = "PR history" and `noHistory`. **Missing keys to add** (P3.7): degraded badge, one label per reason, resync button, the "Prior PRs touching these files" title.

## 6. `get_blast_radius` as shown in the video

- Description: "Get the blast radius (impact map) of a pull request — changed symbols, callers, impacted endpoints, and prior PRs touching the same files."
- Args: `pr_id` (required: uuid, PR number, or part of the title), `repo` (optional: `owner/name`, `name`, or repo id) — same as the video's `run_agent_on_pr`.
- Response: the raw facade shape plus extras: `changedSymbols[{file,name,kind}]`, `callers[{file,symbol,viaSymbol,line,rank}]`, `impactedEndpoints[]`, `factsByFile{file:{endpoints,crons}}`, `degraded`, `priorPrs[{id,number,title,openedAt,status}]`, `summary`.
- With `degraded: false` there is no `reason` key. All five `rank` values tie (`0.0029013345069881244`), so sorting by rank (P3.5) needs a tie-break. `factsByFile` keeps empty arrays.
- **The video's tool output is the facade shape, not the `BlastRadius` contract.** P2.2 (route validated by the contract) + P1.7 (tool forwards the route) mean our tool output differs from the video (D1, D8).
- Our lab tools: names `devdigest_*`, args `repo` + `pr` (number) via `resolvePullId`; useful 404 text exists in `withToolErrors` / `resolvePullId`.

## 7. Repo facts that shape the implementation (read-only inventory, 2026-12-01)

- Facade `getBlastRadius` (`server/src/modules/repo-intel/service.ts:217-301`): persistent path when the flag is on and the index is `full`/`partial`; otherwise fallback with `degraded: true, reason: 'no_data'`.
- **Throwing:** the fallback never throws, but the persistent path calls `getSymbolRows` / `getResolvedCallers` / `getFileFacts` unguarded (`service.ts:221`, `320-372`): a DB error propagates. The route must catch and degrade.
- **Fallback re-parses clone files** (`readClone` + `extractEndpoints`, `service.ts:286-292`, ripgrep `codeIndex`): hitting it breaks P2.1. It has `rank: 0` and no `factsByFile` → no crons, no per-symbol endpoints.
- `DegradedReason` = `flag_off | index_failed | index_partial | repo_too_large | no_data` (`types.ts:27-32`); the UI needs a label for each.
- The facade **caps callers at 20 in total**, not per symbol (`service.ts:383`), **after a global sort by rank** (`:369`): a low-rank symbol can lose all its callers.
- **`BFS_DEPTH` is not used by blast** (one hop only; used by `getCriticalPaths`, `:687`, `:710`).
- **A `partial` index returns `degraded: false` and can return zero callers:** on the soft-budget path `file_rank` / `file_facts` are not written (`pipeline/full.ts:212`, `230-253`) and `getResolvedCallers` inner-joins `file_rank` (`repository.ts:530-536`). `partial` also covers graph failure and parse errors (`full.ts:215-217`). It looks like "no callers", so the no-callers text must check `getIndexState().status/reason` first.
- The facade **logs nothing**; P2.1 needs a log line in the new route/service.
- Declaring file excluded (P2.5) because `decl_file` is resolved only through an import edge (`resolveReferences`, `repository.ts:418-436`); same-file refs keep NULL and are dropped. The fallback skips them explicitly (`service.ts:268`). Cover with a test.
- **Symbols have no rank**, only callers do (`types.ts:57-71`); P3.5 needs a derived symbol rank (e.g. max caller rank).
- **Link SHA:** caller lines come from the index at `lastIndexedSha`; linking with the PR `head_sha` can point at a shifted line if they differ (P1.5).
- Clone depth 1 (`repos/constants.ts:16`); resync fetches depth 50 (`simple-git.ts:23,145-150`). Git history is partial either way.
- Contract `BlastRadius` (`server/src/vendor/shared/contracts/brief.ts:44-71`) has no `degraded`/`reason`/history fields; `PrHistory` at `:92-105`. Client copy identical. Changing the contract = mirror to `client/src/vendor/shared`.
- Smallest module to copy: `server/src/modules/smart-diff/` (routes/service/repository/helpers); registry `server/src/modules/index.ts:28-41` (comment already names "blast").
- `pr_files` is filled only when the PR detail was fetched; `pull_requests` has no `merged_at`; clones are shallow (depth 1) → `git log -- path` is useless for history.
- Client: `OverviewTab` gets only `{prId, prBody}`; `repoFullName` and `head_sha` live in `PrDetailView` and must be passed down. `blast` i18n namespace is auto-registered. Client imports from `@devdigest/shared` are type-only.
- Existing client hooks `useRepoIntelStatus` / `useResyncRepoIntel` (`client/src/lib/hooks/repo-intel.ts:31,42`): reuse for P1.6 / P3.6.
- MCP: `registerGetBlastRadius(server)` takes no api; add `getBlastRadius` to port `DevDigestApi` + `HttpDevDigestApi`; template `get-conventions.ts`; mcp-server has no tests. Replace the stub's `outputSchema {status: 'not_implemented', message}` (`get-blast-radius.ts:19-22`); add blast radius to `INSTRUCTIONS` (`mcp-server/src/index.ts:12-13`); the generic 404 text (`format.ts:115-116`) talks about "agent values" — misleading for this tool (P2.8).
- Index state: `GET /repos/:id/index-state` → `{status: full|partial|degraded|failed, …}`; `POST /repos/:id/resync` → 202.

## 8. Decisions (filled in by the user before planning)

See the decision log in the PR description; each item below records the user's choice.

| # | Question | Decision |
|---|---|---|
All accepted by the user on 2026-12-01 ("делай как нужно" = take the recommendations).

| # | Question | Decision |
|---|---|---|
| D1 | Route response shape | Contract `BlastRadius` extended with `degraded`, `reason`, `index_status`, `history` (PrHistory items) and `limits` (`max_callers_per_symbol`, `bfs_depth` from `constants.ts`); change mirrored in both `vendor/shared` copies. Computed on request, no cache. The MCP tool returns the route response unchanged. Differs from the video, whose tool returns the raw facade shape (P1.7 + P2.2 require the contract). |
| D2 | Caller limit | Fix the facade: cap at `MAX_CALLERS_PER_SYMBOL` **per changed symbol** (after per-symbol rank sort), not 20 in total. |
| D3 | BFS depth 2 | Not implemented (facade is one hop). `bfs_depth` is reported in `limits` from `constants.ts`; "Not done" says blast is one hop. |
| D4 | Incomplete index | Route reads `repoIntel.getIndexState(repoId)`. `partial` / `failed` / `degraded` → badge with the reason + Resync button (`useRepoIntelStatus` / `useResyncRepoIntel`). The "no callers" text only when status is `full`. |
| D5 | Prior PRs source | This repo's PRs in the DevDigest DB whose `pr_files` overlap the PR's changed files (as in the video), excluding the PR itself, newest first. `PrHistoryItem.merged_at` filled from `updated_at` (no `merged_at` column), `notes` empty; listed in "Not done". No GitHub API calls. |
| D6 | Graph | Tree / Graph segmented switch in the card (design, P3.2). Graph = 4 columns symbols → callers → endpoints → crons with hover highlighting and tooltips as in the video, plus an "expand" button opening it full screen. |
| D7 | Tree | As in the design: first symbol open; `↳ file:line` GitHub link + caller name; endpoint chips (accent) and cron chips (warn) in separate rows. Header: counter chips + the `summary` line (as in the video). |
| D7a | Card look (amends D7, 2026-12-01) | After comparing the running app with the design prototype, the user asked for the design's look ("там немного отличается дизайн … делай как нужно"): one header row of plain stats (icon + bold number + label, "cron") with the `Tree | Graph` segmented control on the right; **no separate `summary` line** in the card (the string stays in the route and MCP response); Prior PRs as the design's bordered accordion (timeline, `#n` + title, avatar + author · date; overlapping files instead of the design's notes, which we have no data for). The graph stays the video's 4-column graph. Overview cards are capped at 640 px with scrollable bodies (user: "сделать скроллебл"). |
| D8 | MCP tool | Keep `devdigest_get_blast_radius(repo, pr)` like the other 4 lab tools; own 404 text, `INSTRUCTIONS` entry, real `outputSchema`, `readOnlyHint: true`. |
| D9 | Test PR | **Revised after planning:** the main test PR changes `getContext` in `server/src/modules/_shared/context.ts` (imported by all 12 `routes.ts`; endpoints are detected in the 9 whose path is on the `app.get(` line, `adapters/codeindex/extract.ts:186`). `reviews/helpers.ts` (the LMS example) has only non-route importers (`findings.ts`, `run-executor.ts`, `service.ts`), so with one hop it shows callers but 0 endpoints and fails P1.4. A second PR changes a function with no callers for the empty state. Targets and commands: `docs/plans/blast-radius/test-prs.md`. |
| D14 | Graph edges caller → endpoint/cron | `BlastCaller` gains `endpoints` and `crons` (from `factsByFile` of its file); `BlastRadius` gains `indexed_sha` (D11) and reason `read_error` (facade DB error). Contract extension beyond D1, needed to draw the video's graph. |
| D10 | Branch | `feat/l04-homework` from `origin/main`. |
| D11 | Link SHA | `lastIndexedSha` (caller lines come from the index at that commit); show a hint when it differs from the PR head. |
| D12 | Fallback path | The route does not use the clone-reparsing fallback: no usable index → `degraded` with the reason + Resync. Keeps P2.1 true. |
| D13 | Symbol order | Max caller rank desc, then caller count desc, then name. |
