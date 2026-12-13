# devdigest-mcp — Development Plan

Course lab L04. This plan replaces the earlier version of this file (package `mcp/`,
npm, own Zod schemas, build step), which is **superseded**. It follows the
instructor's plan (video 2, `docs/plans/mcp-server.md`, tasks T0–T12, see
`docs/plans/devdigest-mcp/instructor-plan-vs-ours.md`) with the user's decisions
applied on top. Where the two disagree, the row is marked **CONFLICT** and the
user's decision wins.

Sources: "Lab p.N" = `L04-Lab-mcp.pdf`, "Lecture p.N" = `L04-MCP-Servers-Hybrid-Patterns.pdf`
(page references as supplied by the coordinator; the PDFs were not opened for this plan).
Evidence levels on key claims: **V** = command run and output seen, **R** = read in
code or docs during planning, **I** = inferred from R, **A** = assumption, not
verified (each one has a check in a task or a Risk).

## Overview

A local **stdio MCP server** in a new standalone package `mcp-server/`
(`@devdigest/mcp-server`, pnpm, `tsx`, no build step) that lets Claude Code and the
MCP Inspector use DevDigest through five tools: list the reviewer agents, run one
agent on one PR and wait for its findings, read the findings of a finished run, read
a repo's conventions, and an honest blast-radius stub.

It is a **thin, deterministic wrapper over the existing Fastify API** on
`http://localhost:3001`: no LLM inside the server, no business logic copied (agent
selection, the review run, grounding, scoring and verdicts stay in `server/` and
`reviewer-core/`). It is **never started by `./scripts/dev.sh`**; a client (Inspector,
Claude Code via the root `.mcp.json`, picked up at session start) spawns it over stdio
when needed.

User-visible result: in Claude Code, "review PR #3 with the Security Reviewer and say
whether there are critical findings" makes the model call
`devdigest_list_agents` → `devdigest_run_agent_on_pr` → `devdigest_get_findings` and
quote real DevDigest findings. Target startup cost: 5 tools ≈ 1.3k tokens in
`/context` (instructor measured 1,300).

## Locked decisions

| # | Decision | Source | Note |
|---|---|---|---|
| L1 | Package folder `mcp-server/`, top-level, standalone (own install, not a workspace) | instructor | |
| L2 | `package.json`: name `@devdigest/mcp-server`, version `0.1.0`, `"type": "module"`, `"private": true` | instructor (video ~7:30) | |
| L3 | Package manager **pnpm** | user + instructor | instructor confirmed pnpm in later frames |
| L4 | Runtime **`tsx`, no build step**: `start: tsx src/index.ts`, `typecheck: tsc --noEmit`, `inspect: npx @modelcontextprotocol/inspector tsx src/index.ts` | user + instructor | |
| L5 | `@devdigest/shared` consumed via a **tsconfig path alias** to `../server/src/vendor/shared` (`index.ts` and `/*`); no contract added, none edited | user + instructor | **CONFLICT** with the superseded plan (own schemas): user wins, alias. Additional rule (I): only `import type` from the alias, so nothing from `server/` is loaded at run time (see T0 gotchas) |
| L6 | Tool names prefixed **`devdigest_`**, snake_case | user + instructor (video) | **CONFLICT** with the bare names in the lab checklist and the course examples (`list_agents`, ...; Lab, Lecture): user wins; the same five tools, only prefixed |
| L7 | Tool descriptions = the exact texts in `instructor-plan-vs-ours.md` § "Tool descriptions — DECIDED" | user | **CONFLICT** with the description texts seen in the video ~7:30–7:50 (e.g. list_agents "List the reviewer agents configured in DevDigest (id, name, model, enabled) ... do not guess or invent agent ids"; get_findings "Identify the PR with repo + pr; optionally pass run_id ..."): user's file wins |
| L8 | Root **`.mcp.json`** registers the stdio server, with `MCP_TOOL_TIMEOUT` in its `env` | user + instructor | |
| L9 | Orchestration (resolve, trigger → poll → fetch, "pick review by run") lives in **`src/core/`** (onion fix from video 2, prompt 3); tool files stay thin adapters | user + instructor's own fix | **CONFLICT** with the instructor's layout `http/resolve.ts`: user's "orchestration in `src/core/`" wins, so resolve moves to `src/core/resolve.ts` |
| L10 | Server `instructions` = our text (lab A6); the instructor's plan has none | user | improvement over the instructor |
| L11 | Server info: name `devdigest`, version `0.1.0` (Inspector shows it) | instructor | |
| L12 | Logs to **stderr** only (and MCP `notifications/message` logging); nothing but JSON-RPC on stdout | instructor | |
| L13 | `run_agent_on_pr` is **blocking**: polls every 2 s up to **120 s**; on timeout returns `{status:"running", run_id}` (not an error) and the description tells the agent to call `devdigest_get_findings` with that run_id | instructor (decision in the video transcript) | differs from the superseded plan (`isError` timeout); no user decision against it |
| L14 | Empty result is **not** an error (`{agents: []}`, `{conventions: []}`) | instructor (default) | |
| L15 | No API endpoint looks up a repo by name or a PR by number; ids are resolved **inside the MCP server** by list + match (`GET /repos`, `GET /repos/:id/pulls`, `GET /agents`). `repo` accepts `owner/name` or a bare `name`; ambiguous bare name → error asking for `owner/name` | instructor (default) + R (routes listed in "API facts") | |
| L16 | Unknown PR error lists the open PR numbers of that repo | instructor (default) | |
| L17 | Blast-radius stub returns `{status:"not_implemented", message}`, no `isError`, no HTTP call | instructor (default) | |
| L18 | Automated unit tests are **deferred** ("write them later", instructor); gates are typecheck, lint, static greps and the manual Inspector / Claude Code checks. An optional task T13 is kept for them | instructor | see Risks |
| L19 | `devdigest_get_findings` concise mode returns `severity, title, file:line, rationale`; `suggestion` (the suggested fix) only in `detailed` | user (field text in L7) | **CONFLICT** with Lecture p.28,36 (get_findings returns severity, file, line, message, **suggested fix**): the user's decided field text wins; the fix is one argument away (`response_format: 'detailed'`) |
| L20 | All string inputs are **trimmed** (`z.string().trim()`) before matching | instructor (video 3: an Inspector call returned "Repo not found" because of surrounding whitespace) | |

Additions this plan makes on top of both (improvements the lab allows; each is small
and listed so it can be refused):
- **A-1** `devdigest_run_agent_on_pr` success output also carries `run_id` and
  `status: "done"` — lab C7 asks to "return the run id and status".
- **A-2** `devdigest_get_findings` takes an optional `agent` (id or name) filter —
  lab C8 asks for "the latest finished **Security Reviewer** run" in a fresh chat,
  where the model has no `run_id`.
- **A-3** `devdigest_get_findings` with `run_id` only works for runs this MCP process
  started (in-memory `run_id → pull` registry), because no API route maps a run id to
  its PR (see "API facts"). Otherwise the error asks for `repo` + `pr`.
- **A-4** Every tool declares an `outputSchema` and returns `structuredContent` plus
  the same JSON as text (lab C4 asks for output schemas).
- **A-5** `.claude/pr-self-review.config.json` routes `mcp-server/**` to the backend
  reviewer, and the root `AGENTS.md` tables gain the package — required by the root
  `AGENTS.md` rule "Change that file when a package is added". The instructor's plan
  says the only change outside the package is `.mcp.json`; the project rule wins over
  the video here (not a user decision).

## Requirements

- **R1** — Package `mcp-server/` (L1–L4) with scripts `start`, `typecheck`, `lint`,
  `inspect`; not referenced by `scripts/dev.sh` (`grep -ci mcp scripts/dev.sh` prints `0`).
- **R2** — Exactly five tools, named and described as in "Tools": `devdigest_list_agents`,
  `devdigest_run_agent_on_pr`, `devdigest_get_findings`, `devdigest_get_conventions`,
  `devdigest_get_blast_radius`. No `list_repos` / `list_prs` tool.
- **R3** — Flat, human-level arguments, trimmed (L20): `repo` (owner/name or name),
  `pr` (PR number, not an internal id), `agent` (agent id, fallback case-insensitive
  name). The server resolves internal uuids itself through `GET /repos`,
  `GET /repos/:id/pulls`, `GET /agents` (L15).
- **R4** — Outcome, not operation (Lecture p.35): `devdigest_run_agent_on_pr` is one
  blocking tool, not create / poll / fetch. It makes one `POST /pulls/:id/review`, polls
  `GET /pulls/:id/runs`, reads `GET /pulls/:id/reviews` and returns
  `{status:"done", run_id, verdict, score, findings, counts}`, or
  `{status:"running", run_id}` after 120 s.
- **R5** — Short descriptions that state when to call, the arguments, what returns and
  the limits (Lecture p.33-34): each description ≤ 3 sentences, "when to call" first;
  every input field has a `.describe()`.
- **R6** — Compact structured output (Lecture p.28,36): only needed fields; findings
  carry `severity, title, file, line, rationale` (= message) in `concise` mode, and
  `suggestion` (suggested fix), confidence, ids, line range in `detailed` (L19); sorted
  CRITICAL → WARNING → SUGGESTION, paged with `offset`/`limit`, with `counts` and `total`.
- **R7** — Errors name the next step, never a bare 404 (Lecture p.35): Zod validates
  arguments; business failures are tool results with `isError: true` and a next-step
  text (error contract below). Empty lists are not errors.
- **R8** — Annotations on every tool, all four hints explicit (Lecture p.37):
  `readOnlyHint: true` on the four reads; `devdigest_run_agent_on_pr` is the only tool
  with `readOnlyHint: false`; no publish or delete tool exists.
- **R9** — Real permissions limited in code: the HTTP client exposes only GET methods
  and one POST (`/pulls/:id/review`); no DELETE, cancel, accept, dismiss, PATCH.
- **R10** — Deterministic server, no LLM inside (Lecture p.6-8): no model SDK, no
  prompt; every value returned comes from the API.
- **R11** — Least privilege for a stdio server that runs with the user's rights
  (Lecture p.16, 38-39): network only to `DEVDIGEST_API_URL`; no filesystem writes, no
  child processes, no secrets read; dependencies limited to the SDK, `zod` and dev
  tools, with versions fixed by the committed `pnpm-lock.yaml`; the README documents
  allow-listing the five tools in Claude Code permissions.
- **R12** — stdout carries only the MCP protocol; logs go to stderr / MCP logging
  (`console.log` and `process.stdout` absent from `src/`).
- **R13** — Server `instructions` (L10) and server info `devdigest` / `0.1.0`; the five
  schemas plus instructions cost ≈ 1.3k tokens in `/context` (E2 target).
- **R14** — `mcp-server/README.md`: from-zero setup, separate start (the client spawns
  the server over stdio; `.mcp.json` is picked up at session start), env vars, the
  5-tool reference, design principles, Inspector + Claude Code verification, the
  port-6277 pitfall, and the token-cost notes (Tool Search vs trimming). Root
  `.mcp.json` registers the server.

## Affected modules & contracts

- **`mcp-server/` (new package)** — everything below.
- **Repo root** — `.mcp.json` (new), `.claude/pr-self-review.config.json` (one bucket
  entry), `AGENTS.md` (package table and verify table rows). `CLAUDE.md` is a symlink
  to `AGENTS.md`; edit `AGENTS.md` only.
- **`server/`, `client/`, `reviewer-core/`, `e2e/`, `scripts/`** — **no change**. All
  needed endpoints exist (next section). Acceptance:
  `git diff --stat main -- server/ client/ reviewer-core/ e2e/ scripts/` prints nothing.
- **Contracts** — none added, none edited. `mcp-server/` reads types from
  `server/src/vendor/shared/index.ts` (which re-exports `contracts/*.ts`, R `index.ts:17-27`)
  through the alias, `import type` only. No mirror into `client/` is involved.

## API facts, verified against the code (R)

All routes resolve the workspace with `getContext` (`server/src/modules/_shared/context.ts:14`);
locally no auth header is needed. `:id` params are uuids (`IdParams`). Errors use the
envelope `ApiErrorBody {error:{code,message,details?}}` (`server/src/vendor/shared/contracts/platform.ts:322`).
Global rate limit 120/min (`server/src/app.ts:96`). There is no lookup route by repo
name or PR number (the route list below is the complete set the MCP needs).

| Client method | Endpoint | Route (file:line) | Facts the MCP relies on |
|---|---|---|---|
| `listAgents()` | `GET /agents` | `server/src/modules/agents/routes.ts:74` | bare `Agent[]` (no envelope); fields `id, name, model, enabled, ...` (`contracts/knowledge.ts:375-390`) |
| `listRepos()` | `GET /repos` | `server/src/modules/repos/routes.ts:33` | `Repo[]` with `id, owner, name, full_name` (`contracts/platform.ts:163-175`) |
| `listPulls(repoId)` | `GET /repos/:id/pulls` | `server/src/modules/pulls/routes.ts:28` | `PrMeta[]`: `id` (nullish in the contract, `platform.ts:200`), `number`, `title`, `status` (`needs_review, reviewed, stale, open, closed, merged`, `platform.ts:196`). **Not a pure read**: syncs from GitHub first and answers **424** when GitHub refuses the repo (`server/src/modules/pulls/service.ts:43-75`) |
| `triggerReview(pullId, agentId)` | `POST /pulls/:id/review` body `{agentId}` | `server/src/modules/reviews/routes.ts:27-44` | per-route limit **10/min** (`:29`); `agentId` looked up **by id only**, unknown → 404 "Agent not found" (`reviews/service.ts:46-57`); response `{pr_id, runs:[{run_id, agent_id, agent_name}], reviews}` (`contracts/review-api.ts:45-57`) |
| `listRuns(pullId)` | `GET /pulls/:id/runs` | `server/src/modules/reviews/routes.ts:102` | `RunSummary[]` newest first; `status` = `running/done/failed/cancelled` or **null** (`contracts/trace.ts:103,110-116`); `error` string |
| `listReviews(pullId)` | `GET /pulls/:id/reviews` | `server/src/modules/reviews/routes.ts:130` | `ReviewRecord[]`; `kind: 'summary'|'review'`, `run_id` **nullable**, `verdict` **nullable**, `score`, `findings: FindingRecord[]` (`contracts/review-api.ts:15-38`); finding fields `id, severity, category, title, file, start_line, end_line, rationale, suggestion?, confidence` (`contracts/findings.ts:47-62`) |
| `listConventions(repoId)` | `GET /repos/:id/conventions` | `server/src/modules/conventions/routes.ts:26` | `ConventionList {candidates[], last_scan, running}`; candidate `rule, evidence_path, evidence_snippet, confidence, accepted, status` (`contracts/knowledge.ts:247-260,306-310`). These are the conventions extracted in L02 (Lab p.10) |
| — (blast radius) | **no HTTP route** | facade only: `server/src/modules/repo-intel/types.ts:147`, `repo-intel/service.ts:217`; `repo-intel/routes.ts` has only `index-state` (`:38`) and `resync` (`:50`) | the stub makes no call |

Not used, on purpose: `GET /runs/:id/trace` (`reviews/routes.ts:122`). The instructor's
T2 lists it for "get_findings by run_id", but `RunTrace` holds no `pr_id`, no repo and
no findings, only `config.pr` (a number) (`contracts/trace.ts:80-97`), so it cannot
locate the review. This is why A-3 exists. Also not exposed by the client: `DELETE /runs/:id`,
`POST /runs/:id/cancel`, `DELETE /reviews/:id`, `POST /findings/:id/(accept|dismiss)`
(`reviews/routes.ts:108,115,136,145`) — R9.

## Architecture changes

### Layout and rings (inward-only imports)

| Ring | Files | May import |
|---|---|---|
| Domain | `@devdigest/shared` types via alias (`import type` only) | — |
| Application | `src/core/ports.ts` (`DevDigestApi` interface the core needs), `src/core/resolve.ts` (repo/PR/agent resolution), `src/core/findings.ts` (pick review, sort, count, page), `src/core/run-registry.ts` (in-memory `run_id → {repoId, pullId}`), `src/core/run-review.ts` (`runReviewAndWait`: trigger → poll → fetch) | domain, other `core/` files; timing values passed in as plain numbers |
| Infrastructure | `src/http/client.ts` (the only `fetch`; `class HttpDevDigestApi implements DevDigestApi`; typed `ApiError` / `ApiUnreachableError`) | `core/ports.ts`, domain types, `config.ts`, `log.ts` |
| Edge | `src/tools/*.ts` (one file per tool: Zod input → core → `format.ts`), `src/index.ts` (composition root: config → client → `McpServer` → register 5 tools → `StdioServerTransport`) | everything |
| Cross-cutting (pure) | `src/config.ts`, `src/log.ts`, `src/format.ts` (`toolOk`, `toolError`, `compactFinding`, `compactAgent`, `compactConvention`, `withToolErrors`) | domain types, the error classes of `http/client.ts` |

Rules: the SDK (`@modelcontextprotocol/sdk`) is imported only in `src/index.ts` and
`src/tools/*.ts`; `fetch` only in `src/http/client.ts`; `src/core/` never imports
`src/http/` (it takes the `DevDigestApi` port). A tool registers as
`register<Name>(server, api)`, mirroring "a service receives what it uses".

### MCP adapter vs business logic

| Stays in `server/` / `reviewer-core/` | In `mcp-server/` (adapter) |
|---|---|
| Agents, their enabled flag, lookup by id | Matching a human agent name / id to an id from `GET /agents` |
| Creating runs, executing the review, grounding, score, verdict | One `POST`, then polling the run status |
| Persisting reviews and findings, run lifecycle | Reading `RunSummary.status`, picking the `ReviewRecord` with that `run_id` and `kind === 'review'` |
| Convention extraction (L02) and acceptance | Shaping candidates to `{rule, file, confidence, accepted}` |
| Blast radius (`RepoIntel.getBlastRadius`) | Nothing yet (stub) |
| PR sync from GitHub | Calling `GET /repos/:id/pulls` to find the PR id |

### Flow

```mermaid
flowchart LR
  CC[Claude Code / MCP Inspector] -- JSON-RPC over stdio --> IDX[index.ts McpServer devdigest 0.1.0]
  IDX --> T[tools/*.ts Zod in, format out]
  T --> CORE[core/ resolve, run-review, findings, run-registry]
  CORE -- DevDigestApi port --> HTTP[http/client.ts only fetch]
  HTTP -- HTTP GET + one POST --> API[(DevDigest API :3001)]
  T -. blast radius stub, no I/O .-> T
  IDX -. logs .-> ERR[stderr / notifications/message]
```

The client spawns the server over stdin/stdout; every tool call goes edge → core →
port → the one HTTP adapter → the Fastify API; the blast-radius tool never leaves the
edge; logs never touch stdout.

### Id resolution (`src/core/resolve.ts`)

Inputs arrive trimmed (L20). There is no API lookup by name or number, so each
function lists and matches (L15):

- `resolveRepoId(api, repo)` → `{repoId, fullName}` | `{error}`: `GET /repos`,
  case-insensitive match of `full_name`; if `repo` has no `/`, match `name`; two or
  more matches → error asking for `owner/name`. Errors are returned, not thrown.
- `resolvePullId(api, repo, pr)` → `{repoId, pullId, fullName}` | `{error}`:
  `GET /repos/:id/pulls`, match `PrMeta.number === pr` with a non-empty `id`; miss →
  error with up to 10 open PR numbers (`status` not `closed`/`merged`).
- `resolveAgent(api, agent)` → `{agentId, name}` | `{error}`: `GET /agents`, exact `id`
  first, then case-insensitive trimmed `name`; several agents share the name → error
  listing their ids.

## Tools

Server: `new McpServer({ name: "devdigest", version: "0.1.0" }, { instructions, capabilities: { logging: {} } })`.

Server `instructions` (verbatim, L10):
> DevDigest: local AI pull-request review. Use these tools to list DevDigest reviewer agents, run an agent on a GitHub PR and read its grounded findings, and read a repo's accepted coding conventions.

| Tool | Description (verbatim, L7) | Input (Zod, flat, strings trimmed) | Output (`structuredContent`) | Endpoint(s) called (file:line) | readOnly / destructive / idempotent / openWorld |
|---|---|---|---|---|---|
| `devdigest_list_agents` | "List configured reviewer agents. Call this first to obtain a valid agent id for devdigest_run_agent_on_pr — do not guess agent names." | none | `{ agents: [{id, name, enabled, model}] }`; empty → `{agents: []}` | `GET /agents` (`agents/routes.ts:74`) | true / false / true / true |
| `devdigest_run_agent_on_pr` | "Run one DevDigest reviewer agent on one pull request in a single call that triggers the review, waits for it and returns the verdict and findings — you do not need to poll. Requires a valid agent id from devdigest_list_agents — do not guess it. If the review takes longer than ~2 min it returns {status:'running', run_id}; call devdigest_get_findings with that run_id later." | `repo: string` "Repository as owner/name (e.g. octocat/hello), or just the name if unambiguous." · `pr: int` "Pull request number (e.g. 42), not an internal id." · `agent: string` "Agent id from devdigest_list_agents. Do not guess — list agents first." | done: `{status:"done", run_id, verdict, score, findings: compactFinding[], counts:{critical, warning, suggestion}}` (A-1); after 120 s: `{status:"running", run_id}` | `GET /repos` (`repos/routes.ts:33`), `GET /repos/:id/pulls` (`pulls/routes.ts:28`), `GET /agents` (`agents/routes.ts:74`), `POST /pulls/:id/review` (`reviews/routes.ts:27`), `GET /pulls/:id/runs` (`reviews/routes.ts:102`), `GET /pulls/:id/reviews` (`reviews/routes.ts:130`) | false / false / false / true |
| `devdigest_get_findings` | "Get the verdict and findings of an already-completed review run. Provide either run_id, or repo + pr. Defaults to a concise summary (top findings + counts by severity); pass response_format:'detailed' for full fields, and use offset/limit to page through large result sets." | `run_id?` "Run id from devdigest_run_agent_on_pr. Prefer this when you have it." · `repo?` / `pr?` "Alternative to run_id: identify the PR by repo (owner/name) and pr number; returns the latest review." · `agent?` "Optional agent id or name: with repo + pr, return the latest review of this agent." (A-2) · `response_format?: 'concise'|'detailed'` "concise (default): severity, title, file:line, rationale. detailed: also suggestion, confidence, ids, line range." · `offset?` / `limit?` "Pagination over findings; defaults keep the response small." Rule: `run_id` or (`repo` and `pr`). | `{ run_id, agent, verdict, score, total, returned, offset, counts:{critical, warning, suggestion}, findings }`; run still running → `{status:"running", run_id}` | `GET /repos`, `GET /repos/:id/pulls`, `GET /agents` (only with `agent`), `GET /pulls/:id/runs`, `GET /pulls/:id/reviews` (lines as above) | true / false / true / true |
| `devdigest_get_conventions` | "Get the coding conventions extracted for a repository (rule, file, confidence, accepted). Use this to justify or check a finding against the repository's house rules." | `repo: string` "Repository name or owner/name, e.g. 'octocat/hello'" | `{ repo, conventions: [{rule, file, confidence, accepted}] }`; empty → `{repo, conventions: []}`. The conventions are those extracted by the L02 Conventions Extractor (Lab p.10) | `GET /repos` (`repos/routes.ts:33`), `GET /repos/:id/conventions` (`conventions/routes.ts:26`) | true / false / true / true |
| `devdigest_get_blast_radius` | "STUB — not yet implemented. Do not rely on this and do not block your report on it; note the limitation and continue." | `repo?`, `pr?` (ignored) | `{ status:"not_implemented", message:"Blast radius not yet available — proceed without it, note the limitation." }` | none (no HTTP route exists, see API facts) | true / false / true / true |

`compactFinding` (concise): `{severity, title, file, line (= start_line), rationale}`;
detailed adds `{id, end_line, suggestion, confidence, category}`. Defaults: concise
`limit` 10, detailed `limit` 20, max 50; `offset` 0. Sort CRITICAL → WARNING →
SUGGESTION, then `file`, then `line`. `counts` and `total` are over all findings of the
review, before paging.

`devdigest_get_findings` selection rules (in `src/core/findings.ts`): only
`kind === 'review'` records; with `run_id` → the record whose `run_id` equals it; with
`repo` + `pr` (+ `agent`) → the newest such record (of that agent). If the matching
run in `GET /pulls/:id/runs` is still `running` (or `status: null`) → `{status:"running", run_id}`.

Future acceptance of `devdigest_get_blast_radius` (homework, Lab p.16; not this lab):
served from the repo-intel cache, answer in < 200 ms, zero LLM calls visible in the
logs. The stub keeps the name, so the homework replaces only its body and description.

### How each description serves search and the lecture rules (lab C4)

- `devdigest_list_agents` — "reviewer agents" are the search words; "call this first ...
  do not guess" steers the order; no input; four fields per agent; the only failure is
  "API unreachable" with the start command.
- `devdigest_run_agent_on_pr` — outcome, not operation (Lecture p.35): "triggers the
  review, waits for it and returns the verdict and findings — you do not need to poll";
  three primitive args; "pr number, not an internal id" prevents mix-ups; honest
  120 s timeout path with the follow-up tool named.
- `devdigest_get_findings` — "verdict and findings of an already-completed review"
  matches "what did DevDigest find"; concise by default, detailed and paging on demand
  (limits stated, Lecture p.33-34); two clearly separated input paths; "No completed
  review yet" names the next tool.
- `devdigest_get_conventions` — "coding conventions ... house rules" matches style
  questions; one argument; drops `evidence_snippet`; unknown repo lists real names.
- `devdigest_get_blast_radius` — named so search finds it, says up front it is a stub;
  no fake data, no error path.

## Token-efficiency checklist (per tool)

| Check | list_agents | run_agent_on_pr | get_findings | get_conventions | get_blast_radius |
|---|---|---|---|---|---|
| Description ≤ 3 sentences: when to call, args, return, limits (Lecture p.33-34) | yes | yes | yes | yes | yes |
| Flat primitive inputs, each with `.describe()`, trimmed | n/a | yes | yes | yes | yes |
| One outcome per tool, not create/poll/fetch (Lecture p.35) | yes | yes | yes | yes | yes |
| Output only needed fields (no prompts, snippets, raw rows) (Lecture p.28,36) | 4 fields | compact findings | concise default | no snippet | 2 fields |
| Large lists bounded (limits / pagination) | n/a | concise findings, `counts` | `limit` ≤ 50 + `offset` | n/a (≤ 20 per extraction, `knowledge.ts:243`) | n/a |
| Ids only where a next call needs them | `id` | `run_id` | ids only in detailed | none | none |
| Empty result is data, not an error | yes | n/a | n/a | yes | n/a |
| Error text names the next step, never a bare 404 (Lecture p.35) | yes | yes | yes | yes | n/a |

Startup cost target: 5 schemas + instructions ≈ 1.3k MCP-tool tokens in `/context`
(instructor measured 1,300; E2). Tool Search on our server works through the
`instructions` text and the descriptions (E8).

## Error contract

Tier 1 — invalid arguments: Zod `inputSchema`; the SDK answers with its own error.
Tier 2 — business failures: `toolError(text)` = `{ isError: true, content: [{type:"text", text}] }`,
no `structuredContent`. Never thrown out of a handler; `withToolErrors` catches the rest.
No API status is passed through bare: every 404 becomes a text that names the next step.

| Case | Detected in | Text |
|---|---|---|
| Agent unknown | `core/resolve.ts` | "Agent '<x>' not found. Call devdigest_list_agents to get valid agent ids." |
| Agent name ambiguous | `core/resolve.ts` | "Agent name '<x>' matches <n> agents (<ids>). Pass the agent id from devdigest_list_agents." |
| Repo unknown | `core/resolve.ts` | "Repo '<x>' not found. Available: <full_name list>. Pass owner/name if ambiguous." |
| Repo bare name ambiguous | `core/resolve.ts` | "Repo name '<x>' matches <full_names>. Pass owner/name." |
| PR unknown | `core/resolve.ts` | "PR #<n> not found in <repo>. Open PRs: <numbers>." |
| GitHub refuses the repo (424) | `http/client.ts` → tool | "GitHub refuses <repo> to the token configured in DevDigest. Fix the token in DevDigest Settings, then retry." |
| No completed review | `core/findings.ts` | "No completed review yet — run devdigest_run_agent_on_pr first, or wait and call devdigest_get_findings with the run_id." |
| `run_id` not known to this process (A-3) | `core/findings.ts` | "Run '<id>' is not known to this DevDigest MCP session. Pass repo and pr (and optionally agent) to get the latest review." |
| Neither `run_id` nor `repo` + `pr` | `tools/get-findings.ts` | "Provide either run_id, or repo + pr." |
| Run failed / cancelled | `core/run-review.ts`, `core/findings.ts` | "Run <run_id> <failed|was cancelled>: <error ≤ 300 chars>. Run devdigest_run_agent_on_pr again or check the run in DevDigest." |
| Run vanished from the run list | `core/run-review.ts` | "Run <run_id> no longer exists in DevDigest. Run devdigest_run_agent_on_pr again." |
| Rate limited (429 on POST) | `http/client.ts` → tool | "DevDigest allows 10 review starts per minute. Wait a minute, then call devdigest_run_agent_on_pr again." |
| API unreachable (fetch rejects / timeout) | `http/client.ts` → `withToolErrors` | "DevDigest API unreachable at <url> — start it with ./scripts/dev.sh." |
| Other non-2xx | `http/client.ts` → `withToolErrors` | "DevDigest API error <status> <code>: <message ≤ 200 chars>." |

Not errors: `{agents: []}`, `{conventions: []}`, `{status:"running", run_id}`,
`{status:"not_implemented", ...}`.

## Phased tasks

User gates (the user runs these; agents never install, never start the Inspector,
never call the live API):
- **U1** after T0: `cd mcp-server` then `pnpm install` (creates `mcp-server/pnpm-lock.yaml`).
- **U2** after T12: the manual checks in "Verification" (Inspector, Claude Code, demo,
  token audit).

### Phase 0 — Scaffold (sequential)

#### T0 — Package skeleton
- Action: create `mcp-server/package.json`: `name "@devdigest/mcp-server"`, `version "0.1.0"`, `private true`, `type "module"`, `engines.node ">=22"`; scripts `start: "tsx src/index.ts"`, `typecheck: "tsc --noEmit"`, `lint: "biome lint ."`, `inspect: "npx @modelcontextprotocol/inspector tsx src/index.ts"`; dependencies `@modelcontextprotocol/sdk: "^1"`, `zod` (same range as `server/package.json:42`, `^3.24.1`); devDependencies `tsx`, `typescript`, `@types/node`, `@biomejs/biome` (same versions as `server/package.json:45-52`). `mcp-server/tsconfig.json` mirrors `server/tsconfig.json` (ES2022, module ESNext, moduleResolution Bundler, strict, noUncheckedIndexedAccess, `verbatimModuleSyntax: false`, `types: ["node"]`, `noEmit: true`, `include: ["src/**/*.ts"]`) with `paths`: `@devdigest/shared` → `../server/src/vendor/shared/index.ts`, `@devdigest/shared/*` → `../server/src/vendor/shared/*`, `zod` → `./node_modules/zod`, `zod/*` → `./node_modules/zod/*` (the `reviewer-core/tsconfig.json:21-26` pattern). `mcp-server/.env.example`: `DEVDIGEST_API_URL=http://localhost:3001`. Placeholder `mcp-server/src/index.ts`: `import type { Agent } from '@devdigest/shared'; export type _Probe = Agent;` (replaced by T10).
- Module: `mcp-server/`
- Type: core
- Skills to use: typescript-expert, zod, security
- Owned paths: `mcp-server/package.json`, `mcp-server/tsconfig.json`, `mcp-server/.env.example`, `mcp-server/src/index.ts` (placeholder)
- Depends-on: none
- Known gotchas: the user runs `cd mcp-server` then `pnpm install` herself (U1); never edit or create a lock file. Imports from `@devdigest/shared` are **`import type` only**: at run time `tsx` would have to resolve the alias and the shared files' `zod` import from `server/node_modules` (I); type-only imports are erased, so the server package need not be installed and the alias matters only to `tsc`. The `zod` path pin keeps `tsc` on one Zod copy. No dependency beyond the SDK and `zod` (R11, R10: no model SDK). Do not touch `scripts/dev.sh`.
- Risk: low
- Acceptance: after U1, `cd mcp-server && pnpm typecheck` exits 0 (proves the alias resolves `Agent`); `grep -ci mcp scripts/dev.sh` prints `0`; `node -e "console.log(Object.keys(require('./mcp-server/package.json').dependencies))"` prints only the SDK and `zod`.

### Phase 1 — Foundation (sequential)

#### T1 — Config and stderr log
- Action: `src/config.ts`: `export const config = { apiUrl, pollIntervalMs: 2000, runTimeoutMs: 120000, requestTimeoutMs: 30000 }`; `apiUrl` from `DEVDIGEST_API_URL` (default `http://localhost:3001`, trimmed, must parse as an `http:`/`https:` URL, trailing slash removed; invalid → throw naming the variable). No secrets. `src/log.ts`: `log.info/warn/error(msg, data?)` writing one line to `process.stderr` via `console.error`, plus `attachMcpLogger(sendFn)` that also forwards to MCP `notifications/message` once the server is connected (wired in T10).
- Module: `mcp-server/src`
- Type: backend
- Skills to use: typescript-expert, security
- Owned paths: `mcp-server/src/config.ts`, `mcp-server/src/log.ts`
- Depends-on: T0
- Known gotchas: nothing may write to stdout (it is the JSON-RPC channel). Never log a response body or a token. `DEVDIGEST_API_URL` is the only network target (R11).
- Risk: low
- Acceptance: `cd mcp-server && pnpm typecheck` exits 0; `grep -rn -e "console.log" -e "process.stdout" mcp-server/src` prints nothing.

### Phase 2 — Adapter and formatting (parallel: T2 ∥ T3)

#### T2 — HTTP client and the core port
- Action: `src/core/ports.ts`: `interface DevDigestApi { listAgents(); listRepos(); listPulls(repoId); triggerReview(pullId, agentId); listRuns(pullId); listReviews(pullId); listConventions(repoId) }` returning `@devdigest/shared` types (`Agent[]`, `Repo[]`, `PrMeta[]`, `ReviewRunResponse`, `RunSummary[]`, `ReviewRecord[]`, `ConventionList`). `src/http/client.ts`: `class HttpDevDigestApi implements DevDigestApi`, the only `fetch`; GETs send `accept: application/json`; `triggerReview` is the **only POST**, with `content-type: application/json` and `JSON.stringify({ agentId })`; each request has `AbortSignal.timeout(config.requestTimeoutMs)`. Errors: `fetch` rejects / aborts → `ApiUnreachableError(url)`; non-2xx → `ApiError(status, url, code, message)` read from the `ApiErrorBody` envelope when present. Bare arrays, no envelope on success (`GET /agents` is a bare array, R).
- Module: `mcp-server/src/http`, `mcp-server/src/core/ports.ts`
- Type: backend
- Skills to use: onion-architecture, typescript-expert, security
- Owned paths: `mcp-server/src/http/client.ts`, `mcp-server/src/core/ports.ts`
- Depends-on: T1
- Known gotchas: one POST per call, never retried (not idempotent; rate limit 10/min, `reviews/routes.ts:29`). A body-less POST with a JSON content type is rejected by Fastify; always send the body. No method for DELETE / cancel / accept / dismiss / PATCH (R9). `PrMeta.id` is nullish in the contract. URLs are built only from `config.apiUrl` plus fixed paths and resolved uuids (R11).
- Risk: medium
- Acceptance: `pnpm typecheck` exits 0; `grep -rn "fetch(" mcp-server/src` lists only `src/http/client.ts`; `grep -rn "POST" mcp-server/src` prints exactly one line, in `src/http/client.ts`; `grep -rn -e DELETE -e PATCH -e cancel -e dismiss mcp-server/src/http` prints nothing.

#### T3 — Result formatting
- Action: `src/format.ts`: `toolOk(data)` → `{ structuredContent: data, content: [{type:"text", text: JSON.stringify(data)}] }`; `toolError(text)` → `{ isError: true, content: [{type:"text", text}] }`; `compactFinding(f, mode)` (concise / detailed fields as in "Tools"; `start_line` surfaced as `line`); `compactAgent` (`id, name, enabled, model`); `compactConvention` (`rule, file ← evidence_path, confidence, accepted`); `withToolErrors(apiUrl, fn)` mapping `ApiUnreachableError` / `ApiError` (424, 429, other) to the error-contract texts and logging the cause to stderr.
- Module: `mcp-server/src`
- Type: backend
- Skills to use: typescript-expert, zod
- Owned paths: `mcp-server/src/format.ts`
- Depends-on: T1
- Known gotchas: `format.ts` needs the error classes of `http/client.ts`; T2 and T3 run in parallel, so T3 imports them by the names fixed in T2's Action (`ApiError`, `ApiUnreachableError`) and its typecheck passes once T2 lands (T3 acceptance runs after both). Shorten free text (`rationale` ≤ 300, `error` ≤ 300, API message ≤ 200 chars). Never pass a bare status through (R7).
- Risk: low
- Acceptance: after T2 and T3, `pnpm typecheck` exits 0; `grep -rn "fetch" mcp-server/src/format.ts` prints nothing.

### Phase 3 — Resolution and stub (parallel: T6 ∥ T9)

#### T6 — Id resolution (core)
- Action: `src/core/resolve.ts` with `resolveRepoId`, `resolvePullId`, `resolveAgent` exactly as in "Id resolution" (list + match over `GET /repos`, `GET /repos/:id/pulls`, `GET /agents`); each trims its string argument again (defence in depth for L20) and returns `{ ... } | { error: string }` with the error-contract texts; takes the `DevDigestApi` port, never `HttpDevDigestApi`.
- Module: `mcp-server/src/core`
- Type: backend
- Skills to use: onion-architecture, typescript-expert
- Owned paths: `mcp-server/src/core/resolve.ts`
- Depends-on: T2
- Known gotchas: no API lookup by name or number exists (L15). `resolvePullId` calls `GET /repos/:id/pulls`, which syncs from GitHub and may answer 424 (`pulls/service.ts:43-75`); let `ApiError(424)` propagate to `withToolErrors`. Agent lookup: id first, then name (the API itself looks up by id only, `reviews/service.ts:52`). An untrimmed value produced "Repo not found" in the instructor's Inspector run (video 3).
- Risk: low
- Acceptance: `pnpm typecheck` exits 0; `grep -rn "http/" mcp-server/src/core` prints nothing; `grep -c "trim()" mcp-server/src/core/resolve.ts` ≥ 3.

#### T9 — `devdigest_get_blast_radius` (stub)
- Action: `src/tools/get-blast-radius.ts`: `registerGetBlastRadius(server)`; input `repo?`, `pr?` (ignored); returns `toolOk({ status: "not_implemented", message: "Blast radius not yet available — proceed without it, note the limitation." })`; description, output schema and annotations from "Tools". No HTTP call, never `isError`.
- Module: `mcp-server/src/tools`
- Type: backend
- Skills to use: typescript-expert, zod
- Owned paths: `mcp-server/src/tools/get-blast-radius.ts`
- Depends-on: T3
- Known gotchas: the real tool is the homework (Lab p.16: repo-intel cache, < 200 ms, zero LLM calls in the logs); do not add a server route now and do not return invented data.
- Risk: low
- Acceptance: `pnpm typecheck` exits 0; `grep -n -e "api" -e "fetch" mcp-server/src/tools/get-blast-radius.ts` prints nothing.

### Phase 4 — Read tools (parallel: T4 ∥ T5 ∥ T7)

#### T4 — `devdigest_list_agents`
- Action: `src/tools/list-agents.ts`: `registerListAgents(server, api)`; no input; `api.listAgents()` → `toolOk({ agents: agents.map(compactAgent) })`; description, output schema, annotations from "Tools"; wrapped in `withToolErrors`.
- Module: `mcp-server/src/tools`
- Type: backend
- Skills to use: typescript-expert, zod
- Owned paths: `mcp-server/src/tools/list-agents.ts`
- Depends-on: T2, T3, T6
- Known gotchas: empty list → `{agents: []}`, not an error.
- Risk: low
- Acceptance: `pnpm typecheck` exits 0; `grep -c "devdigest_list_agents" mcp-server/src/tools/list-agents.ts` ≥ 1.

#### T5 — `devdigest_get_conventions`
- Action: `src/tools/get-conventions.ts`: `registerGetConventions(server, api)`; input `repo: z.string().trim()`; `resolveRepoId` → `api.listConventions(repoId)` → `toolOk({ repo: fullName, conventions: candidates.map(compactConvention) })`; unknown repo → `toolError` with available names.
- Module: `mcp-server/src/tools`
- Type: backend
- Skills to use: typescript-expert, zod
- Owned paths: `mcp-server/src/tools/get-conventions.ts`
- Depends-on: T2, T3, T6
- Known gotchas: these are the L02 conventions (Lab p.10); drop `evidence_snippet`; `accepted` is the contract's boolean (`knowledge.ts:258`), not derived from `status`.
- Risk: low
- Acceptance: `pnpm typecheck` exits 0; `grep -n "evidence_snippet" mcp-server/src/tools/get-conventions.ts mcp-server/src/format.ts` prints nothing.

#### T7 — `devdigest_get_findings` and shared findings logic
- Action: `src/core/run-registry.ts`: `rememberRun(runId, {repoId, pullId, fullName})`, `lookupRun(runId)` (in-memory `Map`, process lifetime). `src/core/findings.ts`: `pickReview(reviews, {runId?, agentId?})` (only `kind === 'review'`, newest first), `sortFindings`, `countBySeverity`, `page(findings, offset, limit)`, and `getFindings(api, input)` returning `{ok: data} | {running: runId} | {error}` per the selection rules in "Tools" (run still `running`/`null` → running; `failed`/`cancelled` → error with the run's `error`). `src/tools/get-findings.ts`: `registerGetFindings(server, api)`; Zod input with `.trim()` on every string; the either/or rule checked at the top of the handler (error text in the contract); `run_id` only → `lookupRun` (unknown → A-3 error); `repo + pr (+ agent)` → `resolvePullId` (+ `resolveAgent`); format with `compactFinding(mode)`.
- Module: `mcp-server/src/core`, `mcp-server/src/tools`
- Type: backend
- Skills to use: onion-architecture, typescript-expert, zod
- Owned paths: `mcp-server/src/core/run-registry.ts`, `mcp-server/src/core/findings.ts`, `mcp-server/src/tools/get-findings.ts`
- Depends-on: T2, T3, T6
- Known gotchas: `ReviewRecord.run_id` and `verdict` are nullable and `kind` may be `summary` (`review-api.ts:27-30`). A `.refine` on the input schema may not be expressible as a raw shape for `registerTool` (A), hence the check in the handler. Never invent a finding: every field comes from the `ReviewRecord` (lab C8). Concise mode omits `suggestion` (L19).
- Risk: medium
- Acceptance: `pnpm typecheck` exits 0; `grep -rn "kind === 'review'" mcp-server/src/core/findings.ts` prints one line; `grep -rn "fetch" mcp-server/src/core` prints nothing.

### Phase 5 — The write tool (sequential)

#### T8 — `devdigest_run_agent_on_pr` and `runReviewAndWait`
- Action: `src/core/run-review.ts`: `runReviewAndWait(api, {pullId, agentId}, {pollIntervalMs, runTimeoutMs, sleep})`: `triggerReview` once → `runs[0].run_id` → `rememberRun` → loop: `sleep(pollIntervalMs)`, `listRuns`, find the run by id; `done` → `listReviews` → `pickReview({runId})` (missing → error "run done but review not found") → `{status:"done", run_id, verdict, score, findings, counts}`; `failed`/`cancelled` → error; `null`/unknown/`running` → keep polling; run absent → "no longer exists" error; elapsed ≥ `runTimeoutMs` (120 s) → `{status:"running", run_id}` (the run is not cancelled; the description tells the agent to call `devdigest_get_findings` with that run_id). `src/tools/run-agent-on-pr.ts`: `registerRunAgentOnPr(server, api)`; Zod `repo: z.string().trim()`, `pr: z.number().int().positive()`, `agent: z.string().trim()` with the verbatim field descriptions; `resolvePullId` and `resolveAgent` **before** the POST (a bad argument never starts a run) → `runReviewAndWait` → `toolOk` with concise findings.
- Module: `mcp-server/src/core`, `mcp-server/src/tools`
- Type: backend
- Skills to use: onion-architecture, typescript-expert, zod
- Owned paths: `mcp-server/src/core/run-review.ts`, `mcp-server/src/tools/run-agent-on-pr.ts`
- Depends-on: T7
- Known gotchas: blocking by design (L13). One trigger per call, no POST retries (10/min). Only `done` is success; `status: null` is still running. Polling every 2 s for 120 s is ≤ 60 GETs per call, inside the global 120/min (`app.ts:96`). The instructor's live run took about 2 min 36 s (video 3), so the timeout path is expected in practice. The tool file holds no loop and no `sleep` (onion fix, L9; outcome not operation, R4).
- Risk: medium
- Acceptance: `pnpm typecheck` exits 0; `grep -n -e "while" -e "setTimeout" -e "sleep" mcp-server/src/tools/run-agent-on-pr.ts` prints nothing; `grep -rn "triggerReview" mcp-server/src` lists `core/ports.ts`, `http/client.ts`, `core/run-review.ts` only.

### Phase 6 — Edge, registration, docs (sequential)

#### T10 — Composition root
- Action: replace the placeholder `src/index.ts`: build `HttpDevDigestApi(config)`; `new McpServer({ name: "devdigest", version: "0.1.0" }, { instructions: <L10 text>, capabilities: { logging: {} } })`; call the five `register*` functions; `await server.connect(new StdioServerTransport())`; `attachMcpLogger` to forward logs as `notifications/message`; one startup line to stderr; `try/catch` around startup → `log.error` + `process.exit(1)`.
- Module: `mcp-server/src`
- Type: backend
- Skills to use: onion-architecture, typescript-expert, security
- Owned paths: `mcp-server/src/index.ts`
- Depends-on: T4, T5, T7, T8, T9
- Known gotchas: SDK 1.x import paths `@modelcontextprotocol/sdk/server/mcp.js` and `@modelcontextprotocol/sdk/server/stdio.js`, `instructions` in the second constructor argument, `registerTool(name, {title, description, inputSchema, outputSchema, annotations}, handler)`, and the logging send method name (`server.server.sendLoggingMessage`) are **A** — check them against the installed `node_modules/@modelcontextprotocol/sdk` type declarations before writing. Unset annotation hints default to destructive/openWorld true (A), so all four are set on every tool (R8). `pnpm start` prints a pnpm banner (seen on `pnpm typecheck`, V); a client must spawn `tsx` directly, never `pnpm start`.
- Risk: medium
- Acceptance: `pnpm typecheck` exits 0; `pnpm lint` exits 0; `cd mcp-server && npx tsx src/index.ts </dev/null | wc -c` prints `0` (stdout clean; the process exits when stdin closes); `grep -rln "@modelcontextprotocol/sdk" mcp-server/src` lists only `src/index.ts` and `src/tools/*.ts`; `grep -rc "registerTool" mcp-server/src/tools` totals 5; `grep -rn -e "node:fs" -e "child_process" -e "openai" -e "anthropic" mcp-server/src` prints nothing (R10, R11).

#### T11 — Registration and repo config
- Action: root `.mcp.json`: `{"mcpServers":{"devdigest":{"command":"npx","args":["tsx","mcp-server/src/index.ts"],"env":{"DEVDIGEST_API_URL":"http://localhost:3001","MCP_TOOL_TIMEOUT":"150000"}}}}` (instructor's line, L8). `.claude/pr-self-review.config.json`: add `"mcp-server/**"` to `buckets.backend` (A-5; `**/pnpm-lock.yaml` is already skipped, line 7).
- Module: repo root
- Type: core
- Skills to use: security
- Owned paths: `.mcp.json`, `.claude/pr-self-review.config.json`
- Depends-on: T10
- Known gotchas: no secrets in `.mcp.json`. Claude Code picks `.mcp.json` up at session start (a new session is needed after a change). `npx tsx` from the repo root must find `tsx`; the root has no `node_modules`, so npx may fetch an unpinned `tsx` from the registry instead of using `mcp-server/node_modules/.bin/tsx` (A; also a pinning concern, Lecture p.38-39). The user checks it (U2: `/mcp` shows devdigest connected); if it fails, the command becomes `mcp-server/node_modules/.bin/tsx` with args `["mcp-server/src/index.ts"]`. `MCP_TOOL_TIMEOUT` (150 s, above the 120 s run limit) in the server's `env` reaches the child process; whether Claude Code reads it from there is A (see Risks). A committed `.mcp.json` starts the server in every Claude Code session in this repo (video 3, f026) — accepted, the lab needs it (D1).
- Risk: low
- Acceptance: `node -e "JSON.parse(require('fs').readFileSync('.mcp.json','utf8'))"` exits 0; `grep -n "mcp-server" .claude/pr-self-review.config.json` prints one line; `grep -ci mcp scripts/dev.sh` prints `0`.

#### T12 — README and root package tables
- Action: `mcp-server/README.md` (skill `mermaid-diagram`): (1) what it is, the flow diagram, "deterministic, no LLM inside"; (2) **from zero, separately** (video 3, prompt 5): prerequisites Node ≥ 22, pnpm ≥ 10, API on `:3001` via `./scripts/dev.sh` (LLM/GitHub secrets belong to the API; the MCP reads none); `cd mcp-server` then `pnpm install`; optional `.env` from `.env.example` (`DEVDIGEST_API_URL`), and `MCP_TOOL_TIMEOUT` (read by the client); `pnpm typecheck`; run modes — a stdio server listens on no port and is not started by `./scripts/dev.sh`, a client spawns it: (A) `cd mcp-server` then `pnpm inspect` → `localhost:6274`, STDIO, command `tsx`, args `src/index.ts`, Connect → Tools → List Tools, and `devdigest_list_agents` must return your agents before you move on to Claude Code (Lab p.13); (B) Claude Code: `.mcp.json` is picked up at session start, so open a new session, approve the project server, `/mcp` → devdigest, 5 tools; (C) `pnpm start` alone only waits for JSON-RPC on stdin; (3) the two-level table "does it start with the app?": `./scripts/dev.sh` → never; Claude Code with the committed `.mcp.json` → at the start of each session in this repo (disable in `/mcp`); (4) 5-tool reference table (name, purpose, inputs, endpoint, annotations) and the note that ids are resolved inside the server by list + match (no lookup endpoint) with trimmed inputs; (5) the design principles (outcome not operation with the blocking 120 s run, flat args, compact output, errors that name the next step, annotations, deterministic); (6) security: the server runs with the user's rights over stdio — allow-list the five `mcp__devdigest__*` tools in Claude Code permissions, network only to `DEVDIGEST_API_URL`, versions fixed by `pnpm-lock.yaml` (Lecture p.16, 38-39); (7) troubleshooting: "Proxy Server PORT IS IN USE at port 6277" = an old Inspector is still running — stop it and rerun `pnpm inspect`; "Repo not found" for a value with spaces is handled by trimming; API unreachable text; (8) token cost and Tool Search (E10): target ≈ 1.3k tokens for the 5 tools, trimming vs Tool Search, read-only as the permission barrier, when Tool Search fails, `alwaysLoad`, why a facade / Code Mode does not fit five different tools; the lab's settings (`GITHUB_TOOLSETS="pull_requests,repos"`, ~15 tools after trim, `ENABLE_TOOL_SEARCH=auto`, Lab p.4-6); link to `docs/plans/devdigest-mcp/token-audit.md`; (9) blast radius: stub now, homework acceptance < 200 ms and zero LLM calls (Lab p.16). Root `AGENTS.md`: add a `mcp-server/` row to "Where things live" (pnpm) and to "Verify a change" (`pnpm typecheck` · `pnpm lint` · manual Inspector), add `mcp-server/pnpm-lock.yaml` to the lock-file list, "Four standalone packages" → "Five" (A-5).
- Module: `mcp-server/`, repo root
- Type: core
- Skills to use: mermaid-diagram, engineering-insights, security
- Owned paths: `mcp-server/README.md`, `AGENTS.md`
- Depends-on: T11
- Known gotchas: English only; no personal names; every command in the README must match `mcp-server/package.json` scripts and `.mcp.json`. The root README pointer is out of scope (instructor).
- Risk: low
- Acceptance: `grep -n -e "pnpm inspect" -e "6277" -e "6274" -e "scripts/dev.sh" -e "200 ms" -e "1.3k" mcp-server/README.md` prints ≥ 6 lines; `grep -n "mcp-server" AGENTS.md` prints ≥ 3 lines; the README script names equal `node -e "console.log(Object.keys(require('./mcp-server/package.json').scripts))"`.

### Phase 7 — Optional, deferred (not part of this lab's done criteria)

#### T13 — Unit tests for the core and tools (optional)
- Action: add `vitest` (same version as `server/package.json:53`) to devDependencies and `test: "vitest run"` to scripts (the user reinstalls, U1 again); `mcp-server/test/resolve.test.ts` (id first then name, ambiguous name, unknown agent hint names `devdigest_list_agents`, padded `" owner/name "` resolves), `test/findings.test.ts` (summary-kind review ignored, CRITICAL first, paging and counts), `test/run-review.test.ts` (fake port + injected `sleep`: bad agent starts nothing, done → findings, failed → error, 120 s → `{status:"running", run_id}`, exactly one POST), `test/server.test.ts` (SDK in-memory transport: 5 `devdigest_*` tools with annotations, no stdout write during a call). No test opens a socket to `:3001`/`:3000` or a database.
- Module: `mcp-server/`
- Type: backend
- Skills to use: typescript-expert, zod
- Owned paths: `mcp-server/package.json`, `mcp-server/test/**`
- Depends-on: T10 (and after T12 if run in this branch)
- Known gotchas: deferred by the instructor ("write them later"); do it only on the user's go. Each test must be seen failing against a broken version first.
- Risk: low
- Acceptance: `cd mcp-server && pnpm exec vitest run` green with the named tests; `pnpm typecheck` exits 0.

## Baseline

- `cd server && pnpm typecheck` → exit 0, only the script header printed (V). The alias in T0 reads these shared files, so they type-check today.
- `git status --short` (V): ` M .gitignore`, `?? docs/plans/auto-pr-review.md`, `?? docs/plans/devdigest-mcp.md`, `?? docs/plans/devdigest-mcp/`, `?? server/specs/007-auto-pr-review.md`. `auto-pr-review` and spec 007 belong to another track: do not stage or edit.
- `mcp-server/` and a root `.mcp.json` do not exist yet (V, `ls -a` of the root). `scripts/dev.sh` has no `mcp` mention (V, grep printed nothing).
- Not run: client, reviewer-core, e2e checks and server test suites (none of them is touched).

## Verification

Agents run only the static checks (1–3). Everything that talks to the live API on
`:3001` (Inspector calls, Claude Code calls, the demo) is the **user's** step U2:
`devdigest_run_agent_on_pr` starts a real model run against the development database.

1. **Typecheck and lint** — `cd mcp-server && pnpm typecheck` → exit 0; `pnpm lint` → exit 0 (no new warnings over the repo baseline).
2. **stdout pollution** — `grep -rn -e "console.log" -e "process.stdout" mcp-server/src` prints nothing; `cd mcp-server && npx tsx src/index.ts </dev/null | wc -c` prints `0`.
3. **Boundaries** — `grep -rn "fetch(" mcp-server/src` → only `src/http/client.ts`; exactly one `POST` in `src/http/client.ts`; no `node:fs`, `child_process` or model SDK in `src/`; `grep -rn "@devdigest/shared" mcp-server/src` → every hit is `import type`; `git diff --stat main -- server/ client/ reviewer-core/ e2e/ scripts/` prints nothing; `grep -ci mcp scripts/dev.sh` → `0`.
4. **MCP Inspector (user, before Claude Code — Lab p.13)** — `cd mcp-server` then `pnpm inspect`; browser at `localhost:6274`, transport STDIO, command `tsx`, args `src/index.ts`, Connect. Server shows `devdigest` `0.1.0`. Tools → List Tools shows **5 `devdigest_*` tools** with descriptions and schemas; check the annotation chips (run_agent_on_pr: Read-only off, Destructive off, Idempotent off, Open-world on; the other four Read-only on). Call each: `devdigest_list_agents` → **our agents** (gate before step 5); `devdigest_get_conventions {repo}` → list (unknown repo → `isError` with available names; `" owner/name "` with spaces still resolves); `devdigest_run_agent_on_pr {repo, pr, agent}` → blocks, then `{status:"done", run_id, verdict, findings}` or after 120 s `{status:"running", run_id}`; `devdigest_get_findings {repo, pr}` → concise verdict; `devdigest_get_blast_radius {}` → `{status:"not_implemented"}`. Negative: `agent: "nope"` → text names `devdigest_list_agents`; `pr: 999999` → text lists open PRs. If it fails with "Proxy Server PORT IS IN USE at port 6277", an old Inspector is running: stop it, rerun.
5. **Claude Code (user)** — open a NEW session in the repo (`.mcp.json` is picked up at session start), approve the project server, `/mcp` → devdigest connected, 5 tools.
6. **Demo (user, video 3)** — chat 1: course prompt 6 (show all devdigest tools, and separately the PRs of the DevDigest repo through the **read-only** GitHub MCP, `github-ro` from `token-audit.md`) and course prompt 7 (find PR #3 "test: Add vulnerable security-demo fixture", run the Security Reviewer via `devdigest_run_agent_on_pr`, return the run id and status). Chat 2 (fresh, GitHub MCP on): course prompt 8 (latest finished Security Reviewer run on PR #3 → structured findings: severity, file, line, short explanation), so `devdigest_get_findings` is visibly called. Instructor's reference result: `request_changes`, score 0/100, several CRITICAL findings.
7. **Token audit (user, `/context`)** — record each step in `docs/plans/devdigest-mcp/token-audit.md`: E2 only devdigest (fresh chat, all other MCP servers off in `/mcp`, `ENABLE_TOOL_SEARCH=false`, restart; **target ≈ 1.3k MCP-tool tokens** for the 5 tools, instructor measured 1,300); E4 all schemas eager (`ENABLE_TOOL_SEARCH=false`); E5 GitHub trimmed — the lab's form is `GITHUB_TOOLSETS="pull_requests,repos"` + `GITHUB_READ_ONLY=1`, expect ~15 tools (Lab p.4-5); for the remote server we use the header twins in `github-ro` (16 tools seen); E6 Tool Search back on — the lab's value is `ENABLE_TOOL_SEARCH=auto`, the default (Lab p.4,6); our runs toggle `false` / `true` explicitly, a stricter variant that makes the on/off difference exact; E7 `/context` again + one real GitHub call; E8 Tool Search with our server (it should be found through the `instructions` and descriptions); E9 GitHub MCP read-only during the demo.

## Testing strategy

| Package | Commands (inside the package) |
|---|---|
| `mcp-server/` | `pnpm typecheck` · `pnpm lint` · static greps of "Verification" 2–3 · manual Inspector and Claude Code (user) · optional `pnpm exec vitest run` after T13 |
| `server/` | none required (no file changes); `pnpm typecheck` is the baseline only |

Unit tests are deferred (L18, T13 optional). Biome: never `biome lint --write`;
do not add `mcp-server/**` to the `overrides` list in `biome.json`.

## Risks & mitigations

- **No automated tests in the lab (L18).** A logic slip in `core/findings.ts` or the
  poll loop is caught only by the manual Inspector run. Mitigation: the core takes a
  port and an injected `sleep`, so T13 needs no refactoring.
- **`run_id`-only lookup works only within one MCP process (A-3).** A fresh chat that
  has only a run id gets an error naming `repo` + `pr`. A server route
  `GET /runs/:id/review` would remove it; out of scope (no server change).
- **Read tools trigger a GitHub sync.** `GET /repos/:id/pulls` syncs from GitHub and
  may write bookkeeping rows (`pulls/service.ts:43-75`), so `readOnlyHint: true` tools
  cause idempotent writes inside DevDigest. Accepted; nothing user-visible changes.
- **Reviews often exceed 120 s** (instructor's run: ~2 min 36 s). The tool then
  returns `{status:"running", run_id}` and the agent follows with `devdigest_get_findings`
  (same process, A-3 registry) — this is the designed path, not a failure.
- **Unpinned versions (Lecture p.38-39).** `@modelcontextprotocol/sdk: "^1"` (instructor)
  is fixed by the committed `pnpm-lock.yaml`; `npx @modelcontextprotocol/inspector`
  in `inspect` and `npx tsx` in `.mcp.json` resolve at run time and are not pinned.
  Accepted for the lab (instructor's lines); the README names it. Pinning the Inspector
  version is a follow-up.
- **`MCP_TOOL_TIMEOUT` placement (A).** Set in the server's `env` (instructor, L8), it
  is passed to the child process; Claude Code may read it only from its own
  environment. The 120 s run limit returns `{status:"running", run_id}` before common
  client limits, so a cut call still leaves a usable follow-up. If a call is cut in U2,
  set `MCP_TOOL_TIMEOUT` in the user's `.claude/settings.local.json` env.
- **`npx tsx` resolution from the repo root (A)** — checked in U2 step 5; fallback
  command in T11.
- **SDK API details (A)** — T10 checks them against the installed type declarations;
  `pnpm typecheck` fails fast on a wrong import or signature.
- **Prompt injection through findings.** Findings are LLM output over an untrusted
  diff; they reach the client's context as data. Mitigation: concise mode, shortened
  text; no other filtering (the review engine's guards are upstream).
- **Rate limits.** 10 review starts/min (per route) → mapped to a clear error, never
  retried; polling stays under the global 120/min.
- **Committed `.mcp.json` auto-starts the server** in every Claude Code session here
  (~1.3k tokens with Tool Search off). Accepted for the lab; README says how to disable it in `/mcp`.
- **PDF page references** come from the coordinator's summary; the PDFs were not read
  while planning (A).

## Out of scope

- Any Fastify route (blast radius, a run → review lookup, a repo-by-name or PR-by-number lookup).
- `list_repos` / `list_prs` tools (gh and the GitHub MCP cover them, lab A4).
- Cancelling or deleting runs from the MCP; `all: true` multi-agent runs.
- The real blast radius (homework, Lab p.16: repo-intel cache, < 200 ms, zero LLM calls).
- A CI workflow, `mcp-server/AGENTS.md` and `INSIGHTS.md` — follow-up candidates
  (unit tests are kept as optional T13).
- Configuring the GitHub MCP server (the user's demo setup, already in `token-audit.md`).
- Root README pointer (instructor).

## Lab traceability (A–F → tasks)

| Lab item | Covered by |
|---|---|
| A1 local `devdigest-mcp`, TS SDK, stdio | T0, T10 |
| A2 thin wrapper, no business logic | T2 (only HTTP), T6/T7/T8 (`core/` orchestrates API calls only), R10, "MCP adapter vs business logic" |
| A3 exactly 5 tools, blast radius honest stub | T4, T5, T7, T8, T9; Verification 4 |
| A4 no `list_repos` / `list_prs` | R2, Out of scope; Verification 4 (5 tools listed) |
| A5 separate start command, not with dev.sh | T0 (`start`, `inspect`), T11, T12 (two-level table); Verification 3 |
| A6 server `instructions` | T10 (L10) |
| B1 short "when to call" description | "Tools" table (L7), R5, T4/T5/T7/T8/T9 |
| B2 flat input schema | "Tools" table, R3 (trimmed), T5, T7, T8 |
| B3 result, not operation | R4, T8 (`runReviewAndWait`, blocking 120 s) |
| B4 compact structured output | R6, T3 (`compactFinding`), T7 (concise/paging), A-4 |
| B5 error leads to the next step | R7, "Error contract", T3, T6, T7, T8; Verification 4 negatives |
| B6 `readOnlyHint` on reads, one write tool | R8, "Tools" annotations, T4/T5/T7/T8/T9; Verification 4 chips |
| B7 domain code limits real permissions | R9, R11, T2 (only GETs + one POST, no delete/cancel/accept); Verification 3 |
| C1 research before planning | done before this plan (research note agreed with the user); not a task |
| C2 Development Plan via planner | this file |
| C3 changes outside the package + onion check | "Affected modules & contracts", "Architecture changes" (rings, adapter boundary), T11, T12 |
| C4 names, descriptions, schemas, annotations, why each helps | "Tools", "How each description serves search ...", "Error contract" |
| C5 run & test from a clean clone | T12 README; Verification 4–5 |
| C6 show all tools + PRs via read-only GitHub MCP | Verification 6 (user) |
| C7 find PR #3, run Security Reviewer, return run id + status | T8 (A-1), Verification 6 (user) |
| C8 latest finished Security Reviewer run → structured findings | T7 (A-2), Verification 6 (user) |
| D1 `.mcp.json` registration | T11 |
| D2 Inspector shows 5 tools, each callable, list_agents returns our agents | T10, T12; Verification 4 (user) |
| D3 Claude Code chain list_agents → run → get_findings quoting real findings | T4, T7, T8 descriptions; Verification 5–6 (user) |
| E1 baseline 52.5k | done (`token-audit.md`) |
| E2 only devdigest-mcp (target ≈ 1.3k) | R13; Verification 7 (user) |
| E3 GitHub MCP 46 tools | done (`token-audit.md`) |
| E4 Tool Search off | Verification 7 (user) |
| E5 GitHub trimmed | Verification 7 (user); `github-ro` command in `token-audit.md` |
| E6 Tool Search back | Verification 7 (user) |
| E7 `/context` + real GitHub call | Verification 7 (user) |
| E8 Tool Search on our server | T10 (`instructions`), descriptions; Verification 7 (user) |
| E9 GitHub read-only in the demo | Verification 6–7 (user) |
| E10 explain trimming vs Tool Search, failures, `alwaysLoad`, facade | T12 README section (8) |
| F Inspector sees 5 tools | Verification 4 |
| F separate start command | T0, T11, T12; Verification 3 |
| F discovery chain, findings quoted | Verification 5–6 |
| F unknown agent / PR → how to find the value | "Error contract", T6; Verification 4 negatives |
| F `/context` numbers for all steps | Verification 7 |
| F GitHub trimmed or deferred, difference explained | Verification 7, T12 (8) |
| F next: Blast Radius homework | T9 stub, "Tools" future acceptance, Out of scope |

## Red-flags check

- [x] Every requirement maps to a task (R1 T0/T11 · R2 T4/T5/T7/T8/T9/T10 · R3 T5/T6/T7/T8 · R4 T8 · R5 T4/T5/T7/T8/T9 · R6 T3/T7 · R7 T3/T6/T7/T8 · R8 T4/T5/T7/T8/T9/T10 · R9 T2 · R10 T0/T10 · R11 T0/T1/T2/T10/T12 · R12 T1/T10 · R13 T10 (+ user E2) · R14 T11/T12)
- [x] Dependencies form a DAG: T0 → T1 → {T2, T3}; T2 → T6; T3 → T9; {T2, T3, T6} → {T4, T5, T7}; T7 → T8; {T4, T5, T7, T8, T9} → T10 → T11 → T12; optional T13 after T10/T12
- [x] Concurrent tasks have non-overlapping owned paths (T2 ∥ T3; T6 ∥ T9; T4 ∥ T5 ∥ T7 — distinct files). `src/index.ts` is owned by T0 (placeholder) and T10, and `package.json` by T0 and optional T13; each later owner depends on T0 transitively
- [x] Hotspot files: none of `container.ts`, `modules/index.ts`, `mocks.ts`, `vendor/shared` (+ mirror), i18n is touched; root `AGENTS.md` has one owner (T12), `.claude/pr-self-review.config.json` one owner (T11)
- [x] Every acceptance is measurable (exit codes, grep output, `wc -c` = 0, Inspector observations)
- [x] No edits to existing shared contracts (read through the alias, `import type` only)
- [x] Lecture rules covered: outcome not operation (R4), short descriptions (R5), compact output (R6), next-step errors (R7), annotations and no publish/delete tool (R8), deterministic (R10), least privilege (R11)
- [x] Blast-radius stub honest now; future acceptance (< 200 ms, zero LLM calls, Lab p.16) recorded, not claimed

## Open questions (each with the default this plan uses)

1. **`get_findings` by `run_id` alone across sessions** — default: works only for runs this MCP process started (A-3); otherwise the error asks for `repo` + `pr`. No server route.
2. **Additions A-1 (`run_id` + `status` in the run result) and A-2 (`agent` filter on get_findings)** — default: keep both; they serve lab C7 and C8.
3. **Repo-integration edits (A-5: gate config bucket, root `AGENTS.md` rows)** — default: do them, because the root `AGENTS.md` requires the gate config to change when a package is added.
