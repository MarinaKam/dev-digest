# mcp-server insights

Append-only. What the code does not show. Newest at the bottom.

## 2026-12-01 — L04 lab build

- **Do not pin `zod/*` in a tsconfig `paths` entry.** With `registerTool` and Zod input
  shapes, a `paths` alias for `zod/*` made `tsc --noEmit` run out of memory: the SDK's own
  Zod types and the aliased copy become two type graphs it tries to unify. Let Node
  resolution find the one `zod` in `node_modules`.
- **MCP Inspector cannot spawn a bare `tsx`.** `pnpm dlx @modelcontextprotocol/inspector tsx
  src/index.ts` fails with ENOENT: the Inspector spawns the command without the package's
  `node_modules/.bin` on `PATH`. The `inspect` script passes `./node_modules/.bin/tsx`.
  `npx` for the Inspector failed on an npm-cache EACCES on this machine; `pnpm dlx` works.
- **Only one Inspector per machine at a time.** A second `pnpm inspect` exits with
  "MCP Inspector PORT IS IN USE at http://127.0.0.1:6274"; open the running one instead.
- **Inspector UI automation:** the Servers/Tools/Console tabs are hidden radio inputs and
  the connect toggle is a Mantine switch whose track intercepts clicks. Click
  `label[for$='-Tools']` (Playwright, agent-browser) and the switch by role/name
  (`Connect or disconnect "tsx"`), or force the click.
- **Inspector Console shows stderr, Logs shows MCP logging.** The Console tab only has the
  server's stderr startup line; per-call `notifications/message` entries appear under Logs.
- **`get_findings` by `run_id` works only in the MCP process that started the run**
  (in-memory `run_id → pull` registry, plan A-3). A run id from another chat answers
  "not known to this DevDigest MCP session"; `repo` + `pr` (+ `agent`) always works.
  The repo+pr answer carries no `status` field, so an agent reading it infers "finished"
  from the verdict.
- **A GitHub MCP server with `Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}` reads the variable
  from the Claude process, not from the shell.** `claude` from a terminal gets it via
  `~/.zshrc`; the desktop app only after `launchctl setenv` and a full quit (⌘Q) and
  relaunch. An empty variable gives "Authorization header is badly formatted".
