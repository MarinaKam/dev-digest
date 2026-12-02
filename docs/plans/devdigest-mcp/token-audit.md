# L04 token audit (/context)

Numbers recorded from `/context` in this repo (Claude Code v2.1.334, Opus 5.5, 1M window).

| Step | State | Total | Notes |
|---|---|---|---|
| E1 baseline | Tool Search on; unused connectors off; `.claude/settings.local.json`: `enableArtifact: false`, `disableClaudeAiConnectors: true` | 52.5k | MCP tools 0, MCP server instructions 725, 144 MCP tools on-demand |
| E2 only devdigest-mcp | fresh chat, all other MCP off, `ENABLE_TOOL_SEARCH=false`, restart | — (ours pending) | Instructor's reference (video 3): 5 tools ≈ 1.3k MCP tools tokens |
| E3 GitHub MCP (plugin `plugin:github:github`, remote) | `/mcp` | — | 46 tools, includes write tools (merge_pull_request, delete_repository, push_files …) |
| E4 `ENABLE_TOOL_SEARCH=false` | all schemas loaded eagerly | 108.1k | +55.6k: MCP tools 32.2k, System tools +27.1k |
| E5 GitHub trimmed: toolsets repos,pull_requests + read-only | `github-ro` (command below), plugin off | — (pending `/context`) | 16 tools, every one marked read-only in `/mcp` (was 46 with write tools): commit details, file contents, latest release, release by tag, tag details, list branches/commits/pull requests/releases/collaborators/tags, single PR details, search code/commits/pull requests/repositories |
| E6 Tool Search back on | `ENABLE_TOOL_SEARCH` = `"true"` in `.claude/settings.local.json` | — | |
| E7 /context + one real GitHub call | | — | |
| E8 Tool Search on our own server | | — | |

## Trimmed, read-only GitHub MCP (E5, E9)

The remote GitHub MCP (`api.githubcopilot.com`) takes its limits as HTTP headers, not env vars
(github-mcp-server `docs/remote-server.md`): `X-MCP-Toolsets` is the remote twin of
`GITHUB_TOOLSETS`, `X-MCP-Readonly` of `GITHUB_READ_ONLY`.

```bash
claude mcp add --transport http github-ro https://api.githubcopilot.com/mcp/ -H 'Authorization: Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}' -H 'X-MCP-Toolsets: repos,pull_requests' -H 'X-MCP-Readonly: true'
```

- The token comes from `GITHUB_PERSONAL_ACCESS_TOKEN`, exported in `~/.zshrc` from `gh auth token`;
  the literal `${...}` is stored and expanded by Claude Code, never the token itself.
- Disable the plugin `plugin:github:github` in `/mcp` during the demo, so only the read-only server is
  connected.
- Check: `claude mcp get github-ro`, `/mcp` → no `merge_` / `delete_` / `push_` / `create_` tools.
- Remove later: `claude mcp remove github-ro`.

## Why trimming and Tool Search are different

- Tool Search defers schemas on the client: it cuts the startup token cost but does not limit what
  the agent may do.
- Read-only mode makes the server never register write tools: a deterministic permission barrier.
- Tool Search limits: needs Opus 4 / Sonnet 4 / Haiku 4.5 or newer; one extra step on first use;
  a vague name or description can miss; it does not shrink large tool responses.
