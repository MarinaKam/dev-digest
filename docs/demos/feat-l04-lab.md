# Demo: L04 lab — DevDigest MCP server

Scenario for the `demo-video` skill, branch `feat/l04-lab`. It shows the stdio MCP
server in `mcp-server/`: the five `devdigest_*` tools listed and called in MCP
Inspector against the running DevDigest API. Lines that start with `Caption:`
appear on screen. Files go to `demo/feat-l04-lab/` (git-ignored).

Setup: stack running (`./scripts/dev.sh`), MCP Inspector running
(`cd mcp-server && pnpm inspect`, web UI on `http://127.0.0.1:6274`, so record with
`DEMO_BASE_URL=http://127.0.0.1:6274`), 1440x900. Plan: `docs/plans/devdigest-mcp.md`.

---

## Video 1 — MCP Inspector: five DevDigest tools over stdio

**Status:** ✅ recorded 2026-12-01 · [01-mcp-inspector.mp4](../../demo/feat-l04-lab/01-mcp-inspector.mp4) · 38 s

**Preconditions:** PR #26 of `MarinaKam/dev-digest` has finished reviews of all five
agents (Security Reviewer: 1 critical, 3 warning, 1 suggestion); the repo has
extracted conventions.
**Changes data:** nothing. Every tool called is read-only; `devdigest_run_agent_on_pr`
is listed but not called.

1. Open `/`. Switch **Connect or disconnect "tsx"** on.
   Caption: L04: DevDigest as an MCP server, started over stdio
2. Click **Tools**. The list shows five `devdigest_*` tools.
   Caption: Five tools, each with a description and an input schema
3. Click **List reviewer agents**, then **Execute Tool**.
   Caption: list_agents returns the real reviewer agents and their ids
4. Click **Get repository conventions**, type `MarinaKam/dev-digest` in **repo**,
   click **Execute Tool**.
   Caption: get_conventions: the repo's house rules, with confidence
5. Click **Get review findings**, type `MarinaKam/dev-digest` in **repo** and `26` in
   **pr**, click **Execute Tool**.
   Caption: No agent given: latest review of every agent, counts summed
6. Type `Security Reviewer` in **agent**, click **Execute Tool**. Hold on the result.
   Caption: One agent: its verdict and grounded findings, file and line
7. Click **Get blast radius (stub)**, then **Execute Tool**.
   Caption: The stub says it is not implemented instead of inventing data
8. Click **Console**.
   Caption: Server logs go to stderr and MCP logging, never to stdout

**Not filmed:** the Claude Code scenario (`/mcp`, review of PR #3 with Security
Reviewer, findings in a fresh chat, `/context`). It runs in the Claude Code chat,
not in a web page, so this skill cannot record it; it is recorded separately as a
screen recording.
