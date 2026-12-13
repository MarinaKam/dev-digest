# mcp-server — `@devdigest/mcp-server`

A stdio MCP server: five `devdigest_*` tools over the DevDigest API (`:3001`).
A thin, deterministic wrapper; review logic stays in `server/` and `reviewer-core/`.
Setup, tools and troubleshooting: `README.md`. Design and decisions:
`docs/plans/devdigest-mcp.md`.

## Commands
- This package uses **pnpm**: `pnpm install` · `pnpm typecheck` · `pnpm lint`.
- `pnpm inspect` opens MCP Inspector on `127.0.0.1:6274`. Only one Inspector can
  run per machine; if the port is in use, open the running one.
- `pnpm start` waits for JSON-RPC on stdin. A client spawns `tsx src/index.ts`
  directly, never `pnpm start`: pnpm prints a banner to stdout and breaks the protocol.

## Verify a change
- `pnpm typecheck` and `pnpm lint` here. There are no unit tests yet: check each
  changed tool in `pnpm inspect` against the running API, read-only tools first.
- `devdigest_run_agent_on_pr` starts a paid review and writes to the dev database:
  call it only with the user's yes.

## Layout
- `src/index.ts` registers the tools; one tool per file in `src/tools/`.
- `src/core/` holds the logic (resolve repo/PR/agent, run and wait, pick and page
  findings, in-memory run registry) and depends only on the `DevDigestApi` port in
  `src/core/ports.ts`.
- `src/http/client.ts` is the only file that calls `fetch`: GET methods plus the one
  `POST /pulls/:id/review`.

## Conventions
- Tool names are `devdigest_<verb>_<noun>`; inputs are flat, human-level (`repo`
  as `owner/name`, `pr` number, `agent` id or name), never internal uuids.
- Every tool has annotations (`readOnlyHint`, `idempotentHint`, `openWorldHint`)
  that match what it really does.
- Business failures are tool results with `isError: true` and a next step;
  an empty list is data, not an error.
- Output is compact by default; `response_format: 'detailed'` adds fields.

## Gotchas
- Never write to stdout: it is the protocol channel. Logs go to stderr and MCP
  `notifications/message` (`src/log.ts`).
- Do not add a tsconfig `paths` entry for `zod/*`: `tsc` runs out of memory.
- `get_findings` by `run_id` only knows runs started by this process (in-memory
  registry); `repo` + `pr` always works.

## Do not touch
- `pnpm-lock.yaml`: changes only through an install the user runs.
- `.env`: local only; `.env.example` holds the one variable, `DEVDIGEST_API_URL`.
