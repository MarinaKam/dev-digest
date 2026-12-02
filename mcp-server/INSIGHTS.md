# mcp-server insights

Append-only. What the code does not show. Newest at the bottom.

## 2026-12-01 — L04 lab build

- **Do not pin `zod/*` in a tsconfig `paths` entry.** With `registerTool` and Zod input
  shapes, a `paths` alias for `zod/*` made `tsc --noEmit` run out of memory: the SDK's own
  Zod types and the aliased copy become two type graphs it tries to unify. Let Node
  resolution find the one `zod` in `node_modules`. Evidence: `mcp-server/tsconfig.json:21`
  (the safe form: a bare `zod` entry, no `zod/*`).
- **MCP Inspector cannot spawn a bare `tsx`.** `pnpm dlx @modelcontextprotocol/inspector tsx
  src/index.ts` fails with ENOENT: the Inspector spawns the command without the package's
  `node_modules/.bin` on `PATH`. The `inspect` script passes `./node_modules/.bin/tsx`.
  `npx` for the Inspector failed on an npm-cache EACCES on this machine; `pnpm dlx` works.
  Evidence: `mcp-server/package.json:13`.
- **Only one Inspector per machine at a time.** A second `pnpm inspect` exits with
  "MCP Inspector PORT IS IN USE at http://127.0.0.1:6274"; open the running one instead.
  Evidence: `mcp-server/package.json:13` (`pnpm inspect`).
- **Inspector UI automation:** the Servers/Tools/Console tabs are hidden radio inputs and
  the connect toggle is a Mantine switch whose track intercepts clicks. Click
  `label[for$='-Tools']` (Playwright, agent-browser) and the switch by role/name
  (`Connect or disconnect "tsx"`), or force the click. Evidence: none in this repo, the
  Inspector UI is the `@modelcontextprotocol/inspector` package started by
  `mcp-server/package.json:13`.
- **Inspector Console shows stderr, Logs shows MCP logging.** The Console tab only has the
  server's stderr startup line; per-call `notifications/message` entries appear under Logs.
  Evidence: stderr in `mcp-server/src/log.ts:16`, MCP logging in `mcp-server/src/index.ts:36`.
- **`get_findings` by `run_id` works only in the MCP process that started the run**
  (in-memory `run_id → pull` registry, plan A-3). A run id from another chat answers
  "not known to this DevDigest MCP session"; `repo` + `pr` (+ `agent`) always works.
  The repo+pr answer carries no `status` field, so an agent reading it infers "finished"
  from the verdict. Evidence: registry `mcp-server/src/core/run-registry.ts:7`, error text
  `mcp-server/src/core/findings.ts:143`, the answer without `status`
  `mcp-server/src/core/findings.ts:81`.
- **A GitHub MCP server with `Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}` reads the variable
  from the Claude process, not from the shell.** `claude` from a terminal gets it via
  `~/.zshrc`; the desktop app only after `launchctl setenv` and a full quit (⌘Q) and
  relaunch. An empty variable gives "Authorization header is badly formatted".
  Evidence: none in this repo; `.mcp.json:3` holds only `devdigest`, the GitHub server is in
  the user-level Claude config.

## 2026-12-01 — get_blast_radius

- **The tool's `outputSchema` is a local Zod shape, not the shared `BlastRadius` value.**
  Importing the Zod value from `@devdigest/shared` would bring a second Zod copy next to
  the SDK's (the same graph problem as the `zod/*` path entry above). Two one-line
  assignability checks (`_localToContract`, `_contractToLocal`) make `pnpm typecheck` fail
  when the contract gains, loses or retypes a field, so edit the local shape when
  `server/src/vendor/shared/contracts/brief.ts` changes. Evidence:
  `mcp-server/src/tools/get-blast-radius.ts:8`, `mcp-server/src/tools/get-blast-radius.ts:49`.
- **The tool forwards `GET /pulls/:id/blast` unchanged and has its own 404 text.** The
  generic not-found text of `withToolErrors` talks about agent values, which misleads here;
  this tool passes `notFound` that names the repo and PR number and says to open the repo in
  DevDigest to sync its PRs. A PR the index never covered answers `degraded` data, not an
  error. Evidence: `mcp-server/src/tools/get-blast-radius.ts:88`,
  `mcp-server/src/http/client.ts:113`.
