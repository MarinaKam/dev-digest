# @devdigest/mcp-server

A local **stdio MCP server** that lets Claude Code and the MCP Inspector use DevDigest through five tools.
It is a thin, deterministic wrapper over the DevDigest API on `http://localhost:3001`: no LLM inside, no
business logic copied. Agent selection, the review run, grounding, scoring and verdicts stay in `server/`
and `reviewer-core/`.

```mermaid
flowchart LR
  CC[Claude Code / MCP Inspector] -- JSON-RPC over stdio --> IDX[index.ts: McpServer devdigest 0.1.0]
  IDX --> T[tools/*.ts: Zod in, compact out]
  T --> CORE[core/: resolve, run-review, findings, run-registry]
  CORE -- DevDigestApi port --> HTTP[http/client.ts: the only fetch]
  HTTP -- GET + one write --> API[(DevDigest API :3001)]
  IDX -. logs .-> ERR[stderr / notifications/message]
```

## Set it up from zero (and start it separately)

Prerequisites: Node >= 22, pnpm >= 10, the DevDigest API on `:3001` (`./scripts/dev.sh`). LLM and GitHub
secrets belong to the API; this server reads none.

```bash
cd mcp-server
pnpm install
pnpm typecheck
```

Optional: copy `.env.example` to `.env` to change `DEVDIGEST_API_URL` (default `http://localhost:3001`).
`MCP_TOOL_TIMEOUT` is read by the MCP client, not by this server (`.mcp.json` sets it to `150000`, above the
120 s run limit).

A stdio server listens on no port and is not a daemon. A **client spawns it** over stdin/stdout:

- **A. MCP Inspector:** `cd mcp-server && pnpm inspect`, open `localhost:6274`, transport STDIO, command `tsx`,
  args `src/index.ts`, Connect, Tools, List Tools. `devdigest_list_agents` must return your agents before you
  move on to Claude Code.
- **B. Claude Code:** the root `.mcp.json` is picked up at session start. Open a new session, approve the
  project server, run `/mcp`: `devdigest` with 5 tools.
- **C.** `pnpm start` alone only waits for JSON-RPC on stdin. A client must spawn `tsx` directly, never
  `pnpm start` (pnpm prints a banner to stdout).

Does it start with the app?

| What | Starts the MCP server? |
|---|---|
| `./scripts/dev.sh` | Never |
| Claude Code with the committed `.mcp.json` | At the start of each session in this repo (disable in `/mcp`) |

## Tools

| Tool | Purpose | Inputs | Endpoints | Annotations |
|---|---|---|---|---|
| `devdigest_list_agents` | List reviewer agents (id, name, enabled, model) | none | `GET /agents` | read-only |
| `devdigest_run_agent_on_pr` | Run one agent on one PR, wait, return verdict and findings; after ~2 min returns `{status:"running", run_id}` | `repo`, `pr`, `agent` | `GET /repos`, `/repos/:id/pulls`, `/agents`, `POST /pulls/:id/review`, `GET /pulls/:id/runs`, `/pulls/:id/reviews` | write, not idempotent |
| `devdigest_get_findings` | Verdict and findings of a finished run | `run_id` or `repo` + `pr`; `agent?`, `response_format?`, `offset?`, `limit?` | as above, no POST | read-only |
| `devdigest_get_conventions` | Extracted repo conventions (rule, file, confidence, accepted) | `repo` | `GET /repos`, `/repos/:id/conventions` | read-only |
| `devdigest_get_blast_radius` | Blast radius of a PR from the code index: changed symbols, callers (file:line), endpoints, crons, prior PRs | `repo`, `pr` | `GET /repos`, `/repos/:id/pulls`, `/pulls/:id/blast` | read-only |

All inputs are trimmed. The API has no lookup by repo name, PR number or agent name, so the server resolves
ids itself by list + match: `repo` is `owner/name` or a bare name (ambiguous bare name asks for
`owner/name`), `pr` is the PR number, `agent` is an id or a case-insensitive name.
`run_id` in `devdigest_get_findings` works for runs this server process started; otherwise pass `repo` + `pr`.

## Design principles

- **Outcome, not operation:** one blocking `devdigest_run_agent_on_pr` (polls every 2 s, up to 120 s) instead of create / poll / fetch.
- **Flat, human-level arguments:** repo name, PR number, agent; never internal uuids.
- **Compact output:** concise findings carry severity, title, file:line and rationale; `detailed` adds the suggested fix, confidence, ids and line range. Sorted CRITICAL, WARNING, SUGGESTION, paged.
- **Errors name the next step:** business failures are tool results with `isError: true`; empty lists are data, not errors.
- **Annotations on every tool** and real limits in code: the HTTP client has only GET methods and one POST.
- **Deterministic:** no model SDK, every value comes from the API.

## Security

The server runs with your rights over stdio. Network goes only to `DEVDIGEST_API_URL`; there are no file writes,
no child processes and no secrets read. Dependencies are the SDK and `zod`, versions fixed by `pnpm-lock.yaml`.
Allow-list the five tools in Claude Code permissions: `mcp__devdigest__devdigest_list_agents`,
`mcp__devdigest__devdigest_run_agent_on_pr`, `mcp__devdigest__devdigest_get_findings`,
`mcp__devdigest__devdigest_get_conventions`, `mcp__devdigest__devdigest_get_blast_radius`.

## Troubleshooting

- `Proxy Server PORT IS IN USE at port 6277`: an old Inspector is still running. Stop it and rerun `pnpm inspect`.
- `Repo not found` for a value with spaces around it: inputs are trimmed, so this no longer happens.
- `DevDigest API unreachable at <url>`: start the API with `./scripts/dev.sh` or fix `DEVDIGEST_API_URL`.
- `GitHub refuses this repository`: fix the GitHub token in DevDigest Settings.

## Token cost

Target: about 1.3k tokens for the 5 tool schemas plus instructions in `/context` (the instructor measured 1,300).
Trimming schemas and descriptions is the first lever; Tool Search (`ENABLE_TOOL_SEARCH`) defers tools and
finds them by description, and can miss a tool, in which case `alwaysLoad` keeps it in context. The read-only
annotations are the permission barrier. A facade or Code Mode does not fit five unrelated tools. The lab's
settings: `GITHUB_TOOLSETS="pull_requests,repos"` (about 15 GitHub tools after the trim) and
`ENABLE_TOOL_SEARCH=auto`. Measurements: [token-audit](../docs/plans/devdigest-mcp/token-audit.md).

## Blast radius

`devdigest_get_blast_radius` reads the precomputed repo-intel index through `GET /pulls/:id/blast`. It calls no
model and returns the route body unchanged (also as `structuredContent`, validated by the tool's `outputSchema`).

Inputs: `repo` (`owner/name` or a bare name), `pr` (PR number).

Output fields:
- `changed_symbols[]`: `name`, `file`, `kind` of each symbol the PR changes.
- `downstream[]`: per symbol, `callers[]` (`name`, `file`, `line`, `endpoints[]`, `crons[]`), plus
  `endpoints_affected[]` and `crons_affected[]`.
- `summary`: one-line text of the above.
- `history[]`: prior PRs touching the same files (`pr_number`, `title`, `merged_at`, `author`, `files_overlap`, `notes`).
- `degraded` and `reason`: `degraded: true` means the index is incomplete or unavailable; `reason` is one of
  `flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`, `read_error` (`null` when not degraded).
  Treat a degraded answer as partial: note the limitation and continue.
- `index_status` (`full`, `partial`, `degraded`, `failed`), `indexed_sha`, and `limits`
  (`max_callers_per_symbol`, `bfs_depth`) describe how far the index and the walk reached.

Example call: `devdigest_get_blast_radius {"repo": "octocat/hello", "pr": 42}`. An unknown PR returns an
`isError` result: "DevDigest has no pull request #42 in octocat/hello. ...".
