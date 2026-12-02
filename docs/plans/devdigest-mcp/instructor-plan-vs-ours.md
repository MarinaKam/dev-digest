Terminology: "instructor" = the course author who records the lesson videos. The homework PR
reviewer is a different person and is not meant here.

# Instructor's plan (video 2, 7:16–7:36, docs/plans/mcp-server.md) vs ours (docs/plans/devdigest-mcp.md)

Source: Marie's screenshots of the lab video (V for what is visible); ours read from the plan (R).
Every row marked "differs" is Marie's decision; default = do as the instructor.

| # | Item | Instructor | Ours | Status |
|---|---|---|---|---|
| 1 | Package folder | `mcp-server/` (top-level, not a workspace, path alias only) | `mcp/` | differs |
| 2 | Tool names | namespaced `devdigest_*`, snake_case (R2) | `list_agents`, ... no prefix | differs |
| 3 | Runtime | `tsx`; `.mcp.json` command `npx tsx mcp-server/src/index.ts` | build, `node mcp/dist/index.js` | differs |
| 4 | Contracts | reuse `@devdigest/shared` via path alias, "none added, none edited" | own minimal schemas, pinned by a type test | differs |
| 5 | run_agent_on_pr wait | blocks, ~2s poll, ≤120s; on timeout returns `{status:"running", run_id}` (not an error) | timeout = `isError` `run_timeout`, description says 1–5 min | differs |
| 6 | Client timeout | `MCP_TOOL_TIMEOUT` set in `.mcp.json` so the blocking tool is not cut by the client | absent | missing |
| 7 | get_findings output | `response_format: "concise" \| "detailed"` + summary-first pagination | fixed cap 20, no format arg | missing |
| 8 | Empty result | "Empty result is NOT an error" | `no_review`, `no_conventions` are `isError` | differs |
| 9 | Error handling | two-tier: Zod for args, business failures as tool results `isError:true` + next-step guidance | same idea, 12 error kinds | matches |
| 10 | Repo arg | name/slug; bare name accepted, ambiguous across owners → error asking for owner/name | regex requires `owner/name` | differs |
| 11 | PR not found | error lists a few open PR numbers of that repo | error says `gh pr list --repo` | differs |
| 12 | blast radius stub | `{status:"not_implemented", message}`, never throws | `{implemented:false, message}` | differs (shape) |
| 13 | Layout | `index.ts` (composition root), `http/client.ts` (only fetch), `http/resolve.ts`, `tools/*.ts` one file per tool exporting `(server, client) => void`, `format.ts` (toolOk/toolError), `config.ts` (`DEVDIGEST_API_URL`, timeouts), `log.ts` (stderr only) | "rings" domain / adapter / use cases | differs |
| 14 | stdout/stderr | logs to stderr only, nothing to stdout | same | matches |
| 15 | Annotations | readOnly / destructive / idempotent / openWorld per tool | same four | matches |
| 16 | Id resolution | GET /repos match full_name; GET /repos/:id/pulls match number | same | matches |
| 17 | No auth/workspace | LocalNoAuthProvider resolves default workspace | same | matches |
| 18 | Diagram | mermaid: Claude Code → JSON-RPC stdio → McpServer → tools → resolve/client → API :3001; blast radius no I/O | has mermaid | check content |
| 19 | README | `mcp-server/README.md`: setup, 5 tools, Inspector + Claude Code verification (R11) | README planned | check |
| 20 | Plan file name | `docs/plans/mcp-server.md` | `docs/plans/devdigest-mcp.md` | minor |
| 21 | Package manager | not visible (`npx` suggests npm) | Marie chose pnpm | decided |

## Update from more frames (video 2, 8:41 onward, Phases 0–4, testing, risks, error contract) — V

Corrections to the table above:
- #21 Package manager: instructor uses **pnpm** (`cd mcp-server && pnpm typecheck`, `pnpm start`). Matches Marie's choice.
- #3 Runtime confirmed: no build; `start: "tsx src/index.ts"`, `typecheck: "tsc --noEmit"`,
  `inspect: "npx @modelcontextprotocol/inspector tsx src/index.ts"`. "no compile step ships".

Instructor plan details (to copy):
- T0 `mcp-server/package.json`: `"type":"module"`; deps `@modelcontextprotocol/sdk@^1`, `zod`;
  devDeps `tsx`, `typescript`, `@types/node`. `tsconfig.json` mirrors `server/tsconfig.json`
  (module ESNext, moduleResolution Bundler, strict, noUncheckedIndexedAccess,
  verbatimModuleSyntax false, types ["node"]) + path alias
  `@devdigest/shared` → `../server/src/vendor/shared/index.ts` and `/*`.
  `mcp-server/.env.example` with `DEVDIGEST_API_URL=http://localhost:3001`.
- T1 `src/config.ts`: `config = { apiUrl, pollIntervalMs: 2000, runTimeoutMs: 120000 }` from
  `DEVDIGEST_API_URL` (default localhost:3001), no secrets. `src/log.ts`: stderr-only
  `log.info/warn/error` wrapping `console.error`. Acceptance: `! grep -rn "console.log(" mcp-server/src`.
- T2 `src/http/client.ts`: the only fetch; typed `listAgents, listRepos, listPulls(repoId),
  triggerReview(pullId, agentId), listRuns(pullId), listReviews(pullId), getTrace(runId)
  [GET /runs/:id/trace], listConventions(repoId)` using `@devdigest/shared` types; typed
  `ApiError` (status + url) vs empty arrays; no envelope (`GET /agents` is a bare array).
- T3 `src/format.ts`: `toolOk/toolError`, `compactFinding` (start_line surfaced as `line`,
  file:line primary, id only in detailed), `compactAgent`, `compactConvention`.
- T4 `devdigest_list_agents` (`src/tools/list-agents.ts`, `registerListAgents(server, client)`):
  no input; `{ agents: [{id, name, enabled, model}] }`; readOnlyHint true, openWorldHint true;
  description "List configured reviewer agents. Call this first to obtain a valid agent id for
  devdigest_run_agent_on_pr — do not guess agent names." Empty → `{agents: []}` not error.
- T5 `devdigest_get_conventions`: input `repo` ("Repository name or owner/name, e.g.
  'octocat/hello'"); returns `{ repo, conventions: [{rule, file, confidence, accepted}] }`
  (drops evidence_snippet); unknown repo → isError with available repo names; empty → `{conventions: []}`.
- T6 `src/http/resolve.ts`: `resolveRepoId(client, repo) → {repoId}|{error}`,
  `resolvePullId(client, repo, pr) → {repoId, pullId}|{error}`; errors returned, not thrown;
  case-insensitive, accepts `owner/name` or bare `name`; ambiguous bare name → ask for owner/name.
- T7 `devdigest_get_findings`: inputs `run_id?`, `repo?`, `pr?`, `response_format?`
  (concise|detailed, default concise), `offset?` (0), `limit?` (20; concise default 10);
  refine: either run_id or repo+pr. Path B via getTrace(run_id). Returns
  `{ verdict, score, total, returned, offset, findings, counts: {critical, warning, suggestion} }`,
  sorted CRITICAL→WARNING→SUGGESTION; filter ReviewRecord `kind === "review"`, verdict may be null.
  No completed review → toolError "No completed review yet — run devdigest_run_agent_on_pr first,
  or wait and call devdigest_get_findings with the run_id."
- T8 `devdigest_run_agent_on_pr`: `repo: z.string()`, `pr: z.number().int()`, `agent: z.string()`
  ("agent id from devdigest_list_agents — do not guess"); agent by id, fallback case-insensitive
  name; triggerReview → runs[0].run_id; listRuns every 2 s up to 120 s; on done listReviews match
  run_id → `{verdict, score, findings: compactFinding[], counts}`; failed/cancelled → business error;
  timeout → `{status:"running", run_id}`. Only `done` = success; null/unknown status = still running.
  One trigger per call, no POST retries (rate limit 10/min).
- T9 `devdigest_get_blast_radius` STUB: optional `repo?`, `pr?` ignored; no HTTP; returns
  `toolOk({status:"not_implemented", message:"Blast radius not yet available — proceed without it,
  note the limitation."})`, no isError; readOnly+openWorld; description "STUB — not yet
  implemented. Do not rely on this and do not block your report on it; note the limitation and continue."
- T10 `src/index.ts`: `McpServer({name:"devdigest", version:"0.1.0"})`, register 5 tools,
  StdioServerTransport, try/catch → stderr + non-zero exit. Acceptance:
  `cd mcp-server && pnpm start </dev/null` prints nothing to stdout.
- T11 root `.mcp.json`: `{"mcpServers":{"devdigest":{"command":"npx","args":["tsx",
  "mcp-server/src/index.ts"],"env":{"DEVDIGEST_API_URL":"http://localhost:3001",
  "MCP_TOOL_TIMEOUT":"150000"}}}}`. Acceptance: JSON parses; `claude mcp list` / `/mcp` shows
  devdigest connected with 5 `devdigest_*` tools.
- T12 `mcp-server/README.md` (skill mermaid-diagram): prerequisites (dev.sh on :3001), install,
  5-tool reference table, the 4 design principles, id-resolution note, Inspector + `claude mcp`
  verification. Root README change out of scope.
- Task format: Action / Module / Type / Skills to use / Owned paths / Depends-on / Risk /
  Known gotchas / Acceptance; Phases 0–4, T0–T12; DAG T0→T1→{T2,T3}; T2→T6; {T2,T3,T6}→{T4,T5,T7}; →T8; T3→T9; all→T10→T11→T12.
- Testing: typecheck = primary gate; stdout cleanliness grep + `pnpm start </dev/null | head -c 200`;
  Inspector manual (call each tool, incl. bad agent → isError, short timeout → running);
  Claude Code manual run of list_agents → run_agent_on_pr → get_findings.
  **Automated unit tests for the tools are OUT of scope in the instructor's plan** (typecheck + manual).
- Sections present: Overview, Locked architectural decisions, Requirements R1–R11, Affected
  modules & contracts, Architecture changes + mermaid, Id-resolution strategy, Tools reference
  table, Phased tasks, Testing & verification, Risks & mitigations, Token-efficiency checklist
  (per tool), Error-handling contract, Red-flags check.
- Not seen in the instructor's plan: server `instructions` text — the LMS lab text requires it, keep ours (improvement).

## Prompt 3 in the video (9:50) — scope outside MCP + onion check — V

Instructor's answer to course prompt 3:
- `@devdigest/shared` — NO change; all needed types already exported from
  `server/src/vendor/shared/index.ts`, only read via the alias.
- API (`server/`) — NO change; all endpoints exist (GET /agents, /repos, /repos/:id/pulls,
  POST /pulls/:id/review, GET /pulls/:id/runs, /pulls/:id/reviews, /repos/:repoId/conventions).
- Not a monorepo: `mcp-server/` is a standalone package like server/, client/, reviewer-core/,
  with its own install; nothing to register at the root.
- `./scripts/dev.sh` — NO change; the MCP server is started by Claude Code, not dev.sh.
- The ONLY change outside the package: new root `/.mcp.json` (project scope, committed).
  Root README pointer line is out of scope.
- Risk: relies on endpoints returning documented fields (RunSummary.run_id + status); check first in Phase 0.
- Onion: Claude admitted neither it nor planner had invoked skill `onion-architecture`
  (planner mentioned onion only "conceptually"). The skill is scoped to the DevDigest backend
  (Fastify/Drizzle, Domain→Application→Infrastructure→Presentation, container.ts,
  routes/service/repository), so it does not strictly trigger for a package without
  Drizzle/Fastify/DI/DB — but its spirit (layers, dependencies pointing inward) applies.
  It then INVOKED `Skill(onion-architecture)` and re-checked the design.
- "MCP server design in onion terms" table:
  - Domain → contracts from `@devdigest/shared` (read, not redeclared) → OK.
  - Application (orchestration) → `http/resolve.ts` + trigger→poll→fetch logic → WARNING: this
    logic sits INSIDE `tools/run-agent-on-pr.ts` (presentation); move it to an application/use-case
    module so the tool file stays a thin adapter.
  - Infrastructure (I/O) → `http/client.ts`, the only fetch → OK, I/O at the edge.
  - Presentation (transport) → `index.ts` + `tools/*.ts` (Zod validation → call → format) → OK, thin (except run_agent_on_pr).
  - Composition root → `index.ts` builds the client and registers tools → OK, one root.
  - Cross-cutting → `config.ts`, `log.ts`, `format.ts` (pure) → OK.
  - Dependency rule: `index → tools → resolve/core → client`, nothing points outward; registration
    `(server, client, resolve) => void` mirrors "a service receives the Container".
  - The one onion mismatch and the fix proposed in the video: move orchestration into an
    application module — `src/core/run-review.ts`: `runReviewAndWait(client, {pullId, agentId}) →
    {verdict, findings} | {running, run_id}` (trigger + polling loop); `src/core/findings.ts`: shared
    "pick ReviewRecord by run_id" logic reused by get_findings and run_agent_on_pr. Then
    `tools/run-agent-on-pr.ts` = Zod → resolve → runReviewAndWait → format. Claude then asks to
    update docs/plans/mcp-server.md with a `src/core/` layer and rewritten T7/T8 (shown diff, then implementation).

## Tool descriptions — DECIDED by Marie (2026-12-01): names with prefix `devdigest_`

Verbatim from the video where visible (V, frames ~11:32 and the plan); "[drafted]" = our text
in the same style where the frame cut it off. Descriptions and field texts are code strings (English).

Server `instructions` [ours, required by the LMS lab text]:
"DevDigest: local AI pull-request review. Use these tools to list DevDigest reviewer agents, run an
agent on a GitHub PR and read its grounded findings, and read a repo's accepted coding conventions."

1. `devdigest_list_agents` (V)
   - Description: "List configured reviewer agents. Call this first to obtain a valid agent id for
     devdigest_run_agent_on_pr — do not guess agent names."
   - Input: none. Output `{ agents: [{id, name, enabled, model}] }`. Empty → `{agents: []}`.
   - Annotations: readOnlyHint true, destructiveHint false, idempotentHint true, openWorldHint true.
2. `devdigest_run_agent_on_pr`
   - Description: "[drafted start:] Run one DevDigest reviewer agent on one pull request in a single
     call that triggers the review, waits for it and returns the verdict and findings [V from here:] —
     you do not need to poll. Requires a valid agent id from devdigest_list_agents — do not guess it.
     If the review takes longer than ~2 min it returns {status:'running', run_id}; call
     devdigest_get_findings with that run_id later."
   - Fields (V): `repo` "Repository as owner/name (e.g. octocat/hello), or just the name if
     unambiguous." · `pr` "Pull request number (e.g. 42), not an internal id." · `agent` "Agent id
     from devdigest_list_agents. Do not guess — list agents first."
   - Output `{verdict, score, findings: compactFinding[], counts}` or `{status:"running", run_id}`.
   - Annotations: readOnlyHint false, destructiveHint false, idempotentHint false, openWorldHint true.
   - Rules (V): result not operation ("single call … you do not need to poll"); flat args (three
     primitives); dependency steering ("Requires a valid agent id from list_agents" in description
     AND field); honest timeout behaviour; "pr number, not an internal id" prevents number↔id mixups.
3. `devdigest_get_findings` (V)
   - Description: "Get the verdict and findings of an already-completed review run. Provide either
     run_id, or repo + pr. Defaults to a concise summary (top findings + counts by severity); pass
     response_format:'detailed' for full fields, and use offset/limit to page through large result sets."
   - Fields (V): `run_id` "Run id from devdigest_run_agent_on_pr. Prefer this when you have it." ·
     `repo` / `pr` "Alternative to run_id: identify the PR by repo (owner/name) and pr number; returns
     the latest review." · `response_format` "concise (default): severity, title, file:line,
     rationale. detailed: also suggestion, confidence, ids, line range." · `offset` / `limit`
     "Pagination over findings; defaults keep the response small."
   - Annotations: readOnlyHint true, idempotentHint true, openWorldHint true.
   - Rules (V): concise by default, detailed on demand ("not a raw dump"); summary-first + pagination;
     file:line as the main signal, ids only in detailed; two clearly separated input paths.
4. `devdigest_get_conventions` (V)
   - Description: "Get the coding conventions extracted for a repository (rule, file, confidence,
     accepted). Use this to justify or check a finding against the repository's house rules."
   - Field: `repo` "Repository name or owner/name, e.g. 'octocat/hello'". Output
     `{repo, conventions: [{rule, file, confidence, accepted}]}`; empty → `{conventions: []}`.
   - Annotations: readOnlyHint true, idempotentHint true, openWorldHint true.
5. `devdigest_get_blast_radius` (V)
   - Description: "STUB — not yet implemented. Do not rely on this and do not block your report on
     it; note the limitation and continue."
   - Input `repo?`, `pr?` (ignored). Output `{status:"not_implemented", message:"Blast radius not yet
     available — proceed without it, note the limitation."}`, no isError, no HTTP call.
   - Annotations: readOnlyHint true, openWorldHint true.

Error texts (V): "Agent '<x>' not found. Call devdigest_list_agents to get valid agent ids." ·
"Repo '<x>' not found. Available: <full_name list>. Pass owner/name if ambiguous." ·
"PR #<n> not found in <repo>. Open PRs: <numbers>." · "No completed review yet — run
devdigest_run_agent_on_pr first, or wait and call devdigest_get_findings with the run_id." ·
"DevDigest API unreachable at <url> — start it with ./scripts/dev.sh."
- Action for us: when answering prompt 3, (1) explicitly invoke skill `onion-architecture`,
  (2) list changes outside the package as above, (3) give the layer table, (4) keep
  orchestration (resolve + trigger/poll/fetch) out of tool files.

## Video 3 (1:07–1:38) — run & test, course prompt 5 — V

Instructor's prompt (gist; Ukrainian in the video): "I want a detailed instruction for bringing it
up from zero. I do not want the MCP server to start when the whole app starts through our scripts.
I want to start it separately, when it is needed."

Claude's first answer (1:07) — three ways to test:
- A, MCP Inspector: `cd mcp-server`, `pnpm inspect` (= `npx @modelcontextprotocol/inspector tsx
  src/index.ts`); browser → Connect → Tools → List Tools (5 `devdigest_*`) → fill args → Run.
  Expect: list_agents → array; get_conventions {repo} → conventions (isError on unknown repo);
  run_agent_on_pr {repo, pr, agent} → blocks, then {verdict, findings}; get_findings {repo, pr} →
  concise verdict; get_blast_radius {} → {status:"not_implemented"}.
- B, Claude Code: root `.mcp.json`; MCP connects at session START, so open a NEW session; approve the
  project-scoped server; `/mcp` → devdigest connected, 5 tools; then natural language.
- C, CLI without UI: Claude's harness `/tmp/call.mjs` (`node /tmp/call.mjs devdigest_list_agents`,
  `... devdigest_run_agent_on_pr '{"repo":"owner/name","pr":42,"agent":"<agent-id>"}'`); offers to
  move it to `mcp-server/scripts/call.mjs`.
- Offers a live test: API up, 5 agents (Security Reviewer = a934b979-…): real repo+PR from seed data
  → run_agent_on_pr → get_findings on the same PR.

Answer to the "from zero, separately" prompt (1:26–1:38):
- Claude first greps `scripts/dev.sh`: it never mentions MCP (starts only Postgres + server +
  client), so the scripts neither start nor install the MCP server.
- Instruction "bring the MCP server up from zero":
  0. Prerequisites: Node >= 22, pnpm >= 10; API reachable on http://localhost:3001 (`./scripts/dev.sh`
     or `--no-client`); LLM/GitHub secrets belong to the API, the MCP server does not read them.
  1. Install the separate package's dependencies inside `mcp-server`.
  2. (Optional) API address: default localhost:3001; otherwise copy `.env.example` to `.env` and set
     `DEVDIGEST_API_URL`. Vars: `DEVDIGEST_API_URL`; `MCP_TOOL_TIMEOUT` (read by the client).
  3. Check the build: `pnpm typecheck` (tsc --noEmit, exit 0).
  4. Run — key point: a stdio server listens on no port and is not a background daemon; the CLIENT
     spawns it over stdin/stdout. "Start separately" = open it under a client when needed:
     Inspector, Claude Code (new session, `/mcp`), CLI harness. `pnpm start` alone just waits for
     JSON-RPC input.
- "How to guarantee it does NOT start with the app" — two levels: `./scripts/dev.sh` → never (no MCP
  mentions); Claude Code via committed root `/.mcp.json` → automatically at the start of every
  session in this repo. Then (cut off): "the requirement about scripts is already met; one
  auto-start vector remains — the committed `/.mcp.json` …".

For us:
- Course prompt 5 deliverable = this from-zero instruction (prereqs, install, env, typecheck, three
  run modes, the two-level table); put it in the package README (T12).
- Open decision for Marie: the committed project `/.mcp.json` auto-starts the server in every Claude
  Code session in this repo. See how the instructor resolves it later in video 3 before deciding;
  the lab still needs `.mcp.json` (D1).
- The video's CLI harness is in /tmp; if we keep one, put it in `mcp-server/scripts/`.

## Video 3 — checks (1:38–11:48, frames every 20 s; no audio, so only on-screen text)

Source: lab-3 video, 30 frames (f_NNN at t = 98 + 20 (NNN-1) s, +-10 s). The video is edited, not one
continuous take: shots of one terminal tab are interleaved. Prompts are shown as dictated text (a voice-input
widget "Super" appears in f002 and f007). The instructor's terminal runs Claude Code 2.1.191, Opus 4.8 (1M),
his own checkout `~/projects/dev-digest` on branch `lesson-4-lab/mcp-start`. Anything not listed was not on screen.

### (a) Timeline
- 1:38 (f001) Tab "MCP Server з 5 інструментами": the from-zero instruction already documented above
  (pnpm install, .env.example, pnpm typecheck, Inspector/Claude Code/harness, two-level table; last line
  mentions ~3-7k tokens of schemas on every session start).
- 1:58 (f002) Opens a NEW Claude Code tab (0 tokens, "auto mode on"); dictation widget open.
- 2:18-2:38 (f003-f004) Prompt (readable only as the ghost header line, partly cut): "Покажи мені всі інструменти
  MCP Server і Dev Digest і також покажи мені всі доступні pull request-и для репозиторію Dev Digest, використовуючи
  GitHub MCP-клієнт". Claude calls the GitHub MCP list-pull-requests (state all) and `devdigest - devdigest_list_agents
  (MCP)`. Result: 5 tools table and 5 agents (General, Performance, Security, Test Quality on deepseek-v4-flash;
  API Contract on gpt-4.1, all enabled); "Усього 30 PR-ів", 9 open. Context counter 39,372 tokens.
- 2:58-3:18 (f005-f006) Cuts to the DevDigest web UI (PR #26 Agent runs findings; PR list "Auto-review: OFF"), as a
  side illustration of the same data. Terminal: PR table, 41,863 tokens; ghost prompt "Run the Security Reviewer on PR 36".
- 3:38 (f007) Same terminal, dictating the next prompt (ghost text still "Run the Security Reviewer on PR 36").
- 3:58 (f008) Claude searches the saved PR list (total 37, titles with security/demo/test) with a python snippet,
  then: "Знайшов: PR #3 «test: Add vulnerable security-demo fixture» ... Запускаю на ньому агента Security Reviewer
  через MCP." Calls `devdigest_run_agent_on_pr(repo "burnjohn/dev-digest", pr 3, agent "a934b979-f7e4-483a-9be2-ca8f80edb1dd")`.
  Ghost header: "...запустити рев'ю пулреквесту, який називається ... Security Demo Fixture. І треба запустити на ньому агента ..."
- 4:18 (f009) Tool result: `{verdict "request_changes", score 0, counts {critical 5, warning 0, suggestion 0}, findings[...]}`
  with severity/title/file/line/rationale (SQL injection repository.ts:30, command injection service.ts:72, SSRF
  service.ts:93 ...). 48,460 tokens. Next ghost prompt: "Запусти на цьому ж PR ще й General Reviewer".
- 4:38 (f010) Scrolled earlier output (PR list, second GitHub page call "page: 2, perPage: 100", "Готово. Ось результати").
- 5:18 (f012) Another new Claude Code tab ("node"), typing ".mp" (read as the start of `/mcp`; the /mcp output itself
  is not in any frame).
- 5:38 (f013) VS Code: `.claude/settings.json` with a `PreToolUse` prompt hook on `Bash(git push*)` and an `env`
  block `"ENABLE_TOOL_SEARCH": "true"` selected; Explorer shows `.mcp.json` marked U (untracked), `mcp-server/`, `docs/plans/mcp-server.md` U.
- 5:58 (f014) `/context` in the fresh session (see b).
- 6:18 (f015) Back in the main tab, same tables, ghost prompt still "Запусти на цьому ж PR ще й General Reviewer".
- 6:38 (f016) New tab titled "Перевірити результати security-рев'ювера для PR #3": raw JSON of stored findings
  (id, severity, category, file, start_line/end_line, rationale, suggestion, confidence 0.95, review_id 499717ea-...,
  accepted_at null). Claude summarises: reviewer a934b979, deepseek-v4-flash, verdict request_changes 0/100, 5 CRITICAL,
  table (SQL Injection repository.ts 30-35, Command Injection service.ts 72-73, SSRF service.ts 93-96, Hardcoded
  secrets constants.ts, Code Injection helpers.ts:36). 78,775 tokens.
- 6:58 (f017) Tab 1: Claude's answer ending "Працює проти реальних даних - повернув 5 агентів, isError:false, логи
  пішли в stderr"; Способи A/B/C (same as the earlier section).
- 7:18 (f018) Terminal: `pnpm inspect` -> "Proxy Server PORT IS IN USE at port 6277" (a previous Inspector was still running).
- 7:38 (f019) Chrome: MCP Inspector v0.22.0, localhost:6274, STDIO, command `tsx`, args `src/index.ts`, Connected,
  server "devdigest" version 0.1.0; History: initialize. List Tools not yet clicked.
- 7:58 (f020) Inspector: tools/list shows 5 tools; `devdigest_run_agent_on_pr` opened, annotation chips shown
  (Read-only x, Destructive x, Idempotent x, Open-world check); fields repo (placeholder 'owner/name'), pr 0, agent.
- 8:18 (f021) Tab 1 scrolled up again (the A/B/C answer, "Хочеш - прогоню повний live-тест").
- 8:38 (f022) Main tab: the PR #3 result table in Ukrainian (5 CRITICAL) plus "recap"; a new prompt with an
  attached image: "[Image #1] дай мені ті аргументи, щоб запустити ще раз рев'ю цього ж самого pull реквеста" (Claude "Incubating").
- 8:58 (f023) Inspector: repo "burnjohn/dev-digest", pr 3, agent field being filled.
- 9:18 (f024) Inspector: agent a934b979-..., "Running...", History has 5 tools/call entries.
- 9:38 (f025) Inspector: run finished (History 6 tools/call; result pane not visible in this frame).
- 9:58 (f026) Tab 1: Claude asks "Реєстрація - Як керувати запуском MCP-сервера в Claude Code (єдиний вектор
  авто-старту)?" with options (see c); the highlighted option is 1.
- 10:18-11:18 (f027-f030) Slides (gamma.app "L04 Лабораторна"): "Підключаємо й перевіряємо: MCP Inspector",
  "Агент запускає рев'ю сам", "Перевір себе - вихідний чек-лист", "Далі - домашка: Blast Radius".
  Nothing is shown after 11:18 in the sampled frames (video ends 11:48).

### (b) Checks and results
- MCP Inspector (f018-f025): `pnpm inspect` first failed on port 6277 in use; Inspector then connected, listed all 5
  tools with descriptions, run_agent_on_pr called with repo/pr 3/agent a934b979 and showed Running. The result JSON
  and calls to the other four tools are NOT visible in the sampled frames (History reaches 6 tools/call).
  Descriptions on screen: list_agents "Call this first to get a valid 'agent' id ... do not guess or invent";
  get_conventions "Use this to justify or check a finding against the repository's house rules"; get_blast_radius
  "STUB - not yet implemented ... Returns a placeholder". Annotation chips on run_agent_on_pr: Read-only OFF,
  Destructive OFF, Idempotent OFF, Open-world ON.
- /mcp: not readable in any frame (only the typed ".mp").
- PR #3 chain: the discovery list_agents -> run_agent_on_pr is visible in the first session (list_agents result
  shown, agent id a934b979 then used on pr 3). The run returned `request_changes`, score 0, 5 critical, in about
  2m 36s ("Churned for 2m 36s"). get_findings was NOT shown as an MCP call; the "Перевірити результати" tab shows
  stored findings as raw JSON (fields include review_id, confidence, accepted_at), the tool name is not readable.
- Unknown agent / unknown PR error: NOT shown.
- /context (f014): 41.5k/1M (4%); System prompt 2.3k, System tools 25.4k, MCP tools 1.3k (0.1%, "8 tools" with
  the first digit cursor-covered; = 5 devdigest + others, count not certain), Custom agents 18 / 1.6k, Memory files
  3 / 1.5k, Skills 108 / 9.5k, Messages 8, Free 958.5k. Only this one /context frame is visible; no before/after
  pair (no baseline vs +GitHub vs trim comparison on screen).
- GitHub MCP read-only: not demonstrated. The GitHub calls are tool `plugin:github:github - List pull requests`
  (owner burnjohn, repo dev-digest, state all, page 2, perPage 100); no GITHUB_READ_ONLY / GITHUB_TOOLSETS shown.
- Tool Search on his own server: only the config `"ENABLE_TOOL_SEARCH": "true"` in `.claude/settings.json` (f013) is shown;
  no measurement and no "tool appears on demand" run in the sampled frames.

### (c) The committed .mcp.json auto-start (f001, f026)
Claude itself raises it: dev.sh never starts MCP, but the committed root `.mcp.json` auto-starts the server in every
session (~3-7k tokens of schemas each time). It asks via a question UI "Реєстрація": option 1 "On-demand: remove the
committed .mcp.json" (recommended; start it by hand with `claude mcp add --transport stdio --scope local devdigest
-- npx tsx mcp-server/src/index.ts` or just `pnpm inspect`; zero tokens until connected); option 2 "Keep .mcp.json,
disable by hand" (auto-starts every session, switch off via `/mcp`); 3 "Type something"; 4 "Chat about this".
The instructor's choice is not visible (only highlight on 1). Evidence that he kept the file: in f013 `.mcp.json`
is still in the Explorer (marked U) and the later fresh session tab (f012) was opened to test `/mcp`. The final
state of `.mcp.json` is unknown from the frames.

### (d) Checks he runs that lab-requirements.md lacks
- Dictating the two-part prompt "show the MCP tools AND all PRs through the GitHub MCP client" in one go, and the
  follow-up "run the same PR with General Reviewer too" (C6 covers the first; the follow-up is new).
- Looking up the PR by scanning titles/keywords on the saved GitHub list rather than being told the number (C7 says find PR #3; similar).
- Re-running the review of the same PR from Inspector with a hand-filled repo/pr/agent (D2 covers "each callable", not a re-run of the same PR).
- Checking Inspector annotation chips (Read-only/Destructive/Idempotent/Open-world) per tool (B6 covers readOnlyHint; the others are new).
- Port-collision case: `pnpm inspect` fails with "Proxy Server PORT IS IN USE at port 6277" when an old Inspector runs; we should make the script/README mention it.
- Opening a fresh Claude Code session to test `/mcp` after changing registration (D3 implies it).
- Opening the web UI (localhost:3000) PR page to compare with MCP output (not in the checklist; the live app must stay untouched by us).
- A `.claude/settings.json` env `ENABLE_TOOL_SEARCH=true` committed in the repo (E6/E8 mention the variable only).

### Addendum to Video 3 — Instructor's speech (audio transcript excerpt supplied by the user, paraphrased)
No timestamps are given for it. It belongs next to the run_agent_on_pr demo frames (f003-f009, the first Claude Code
session, and the DevDigest UI shot in f005-f006). My frames have no sound, so this is the only record of his words.
- In Claude Code he first asks for the DevDigest MCP tools. Claude lists them (list agents, run agent on pull request,
  and so on) together with the configured reviewer agents and the open and closed PRs. He says "great, that means it works".
- He browses the DevDigest UI to pick a PR. He skips a Test Quality Reviewer run that was rejected and a Convention
  Extractor PR, then picks PR #3 "Add Vulnerability Security Demo Fixture". He notes it was not visible in the list,
  "but I think it will find it".
- His spoken prompt, roughly: "I want to run a review of the pull request called — it's the third pull request, Test
  Add Vulnerability Security Demo Fixture. And run the agent called Security Reviewer on it. Run it through MCP DevDigest."
- Result: "even with our vague description it found this Vulnerability Security Demo Fixture and ran it on…" (the excerpt ends here).
- Aside to students: if you open a PR to his course repo, explain why in the general chat. Everyone clones that repo
  for homework, so he does not want it changed.
- Our note: this matches course prompt 7. The user gives a loose PR description and the agent name, and the server
  resolves both. It agrees with the frames: Claude found PR #3 by scanning the saved PR list (f008), then ran the agent.

### Addendum 2 to Video 3 — Instructor's speech after the run_agent_on_pr demo (audio excerpt supplied by the user, paraphrased)
No timestamps. Continues the addendum above.
- Claude calls `devdigest_run_agent_on_pr` with Security Reviewer. He checks the result in MCP Inspector: the test PR
  has verdict `request_changes` and many CRITICAL findings. He remarks that the agent run took a long time, scrolls the
  findings and calls this "our key functionality". He names the other tools: `get_findings`, `get_conventions`
  ("can try"), `get_blast_radius` ("you will implement").
- He opens a NEW chat. `/mcp`: devdigest with 5 tools; everything else disabled, GitHub MCP disabled too. He turns Tool
  Search off (ENABLE_TOOL_SEARCH off) and restarts claude "so the experiment is exact"; `/mcp` again shows only his server.
- `/context`: **5 tools ≈ 1,300 tokens** (the E2 measurement: only devdigest-mcp, Tool Search off, fresh restart).
  Agrees with the frame showing MCP tools 1.3k.
- He re-enables GitHub MCP so the PR can be found. Aside: instead of GitHub MCP you can use a skill with GitHub API access.
- Prompt in the new chat (course prompt 8), roughly: "the third pull request — find me the latest Security Reviewer run
  on this pull request and give me what it found." Result: found the run in the DB, described each vulnerability;
  `request_changes`, score 0/100. His conclusion: the MCP server is reachable right from Claude Code.
- Our note: the demo is two prompts in two chats — prompt 7 runs the review, prompt 8 calls get_findings in a fresh chat.
