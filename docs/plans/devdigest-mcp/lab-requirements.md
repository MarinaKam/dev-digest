# L04 lab — full requirements checklist (nothing may be skipped)

Rule from Marie (2026-12-01): build exactly what the lab requires; improvements are
allowed, omissions are not. Every item below must be done and shown with evidence.
Sources: L04-Lab-mcp.pdf (16 slides), LMS lab text "Що будуємо / Аудит токенів /
Перевір себе", LMS block "Промпти до лабораторної роботи" (8 prompts).

## A. Server (what we build)
- [ ] A1 Local MCP server `devdigest-mcp`, TypeScript SDK, transport `stdio`.
- [ ] A2 Thin wrapper over the Fastify API; no copy of business logic in the server.
- [ ] A3 Exactly 5 tools: `list_agents`, `run_agent_on_pr`, `get_findings`,
      `get_conventions`, `get_blast_radius` (honest stub now; real one = homework).
- [ ] A4 NO `list_repos` / `list_prs` (gh / GitHub MCP cover them); `list_agents` stays
      because only DevDigest knows the reviewers.
- [ ] A5 Started by its own separate command; NOT started with the main app / dev.sh.
- [ ] A6 Server `instructions`: 1–2 sentences saying for which tasks to look for
      DevDigest tools (main signal for tool search).

## B. Every tool (check each one)
- [ ] B1 Short description: when to call it.
- [ ] B2 Clear input schema, flat arguments (repo, pr, agent as simple values).
- [ ] B3 Result, not operation: `run_agent_on_pr(repo, pr, agent)` creates the run,
      waits, returns findings itself.
- [ ] B4 Compact structured output, e.g. `{verdict, findings[]}`, only needed fields.
- [ ] B5 Error leads to the next step ("agent not found, call list_agents"; unknown PR
      says how to find the right value).
- [ ] B6 `readOnlyHint: true` on read tools; `run_agent_on_pr` is the only write tool.
- [ ] B7 Domain code limits real permissions (not just descriptions).

## C. Course prompts — each produces a shown deliverable
- [ ] C1 Research: current MCP design practices + saving startup context; recommendations,
      trade-offs, sources; agreed before planning.
- [ ] C2 Development Plan via `planner`: assumptions, dependencies, API changes, testing,
      done criteria; questions if info is missing (prompt mentions an attached image).
- [ ] C3 Changes outside the MCP package (Fastify API, domain layer, config, scripts,
      tests); confirm onion-architecture rules; show the MCP-adapter / business-logic boundary.
- [ ] C4 Exact names, descriptions, input schema, output schema, annotations for all tools;
      for each: how the description helps search + finished result, short schema,
      compact output, useful error.
- [ ] C5 Run & test instructions from a clean clone: deps, env vars, separate start
      command, client hook-up, test call; MCP Inspector and Claude Code.
- [ ] C6 Show all devdigest-mcp tools; separately list PRs of the DevDigest repo via
      GitHub MCP in read-only mode. Do not substitute one server for the other.
- [ ] C7 Find PR #3 "test: Add vulnerable security-demo fixture"; run Security Reviewer via
      devdigest-mcp; return the run id and status.
- [ ] C8 For PR #3 find the latest finished Security Reviewer run; return structured
      findings (severity, file, line, short explanation); never invent data.

## D. Connect & verify
- [ ] D1 Server registered in `.mcp.json` (stdio: command, args).
- [ ] D2 MCP Inspector shows all 5 tools with descriptions and correct schemas; each callable;
      `list_agents` returns our agents.
- [ ] D3 Claude Code, scenario "Зроби рев'ю PR №3 агентом Security Reviewer і скажи, чи є
      критичні знахідки": agent goes `list_agents → run_agent_on_pr → get_findings` by
      itself and quotes real DevDigest findings (not model guesses).
      As in video 3 it is two prompts in two chats: course prompt 7 (run the review) in one chat,
      then course prompt 8 (latest finished Security Reviewer run → findings) in a fresh chat with
      GitHub MCP enabled, so `get_findings` is visibly called. Instructor's result: request_changes,
      score 0/100, several CRITICAL findings.

## E. Token audit (/context) — numbers recorded for every step
- [ ] E1 Baseline — 52.5k (done).
- [ ] E2 Only devdigest-mcp connected, measured as in video 3: fresh chat, every other MCP server
      (GitHub included) disabled in `/mcp`, `ENABLE_TOOL_SEARCH=false`, claude restarted; `/mcp`
      shows only devdigest (5 tools); record `/context`. Instructor's reference: MCP tools ≈ 1.3k.
- [ ] E3 GitHub MCP connected; real tool count from /mcp — 46 (done).
- [ ] E4 `ENABLE_TOOL_SEARCH=false`: cost of all schemas.
- [ ] E5 GitHub trimmed: `GITHUB_TOOLSETS="repos,pull_requests"` + `GITHUB_READ_ONLY=1`; compare.
- [ ] E6 Tool Search back (`ENABLE_TOOL_SEARCH=true` / remove var).
- [ ] E7 /context again + call a real GitHub tool, see it appear in context.
- [ ] E8 Tool Search on our own server (slide checklist: "Tool Search на власному сервері").
- [ ] E9 GitHub MCP read-only during the demo.
- [ ] E10 Be able to explain: trimming vs Tool Search (Tool Search cuts schema cost, does
      not limit permissions; read-only is the deterministic safety barrier); when Tool
      Search fails (old models, gateways, extra step, misses, does not shrink responses);
      `alwaysLoad` for always-needed tools; facade / Code Mode vs Tool Search and why a
      facade does not fit our 5 different tools.

## F. Exit checklist (slide 15 + LMS "Перевір себе") — the final proof
- [ ] Inspector sees all 5 tools with descriptions / correct schemas.
- [ ] devdigest-mcp starts with a separate command.
- [ ] Discovery works list_agents → run_agent_on_pr → get_findings, Claude Code quotes findings.
- [ ] Unknown agent or PR → answer says how to find the correct value.
- [ ] /context numbers verified for all steps (baseline → +GitHub → trim → Tool Search →
      Tool Search on own server).
- [ ] GitHub MCP trimmed via GITHUB_TOOLSETS/GITHUB_READ_ONLY or deferred via Tool Search,
      and the difference can be explained.
- [ ] Next: homework Blast Radius (get_blast_radius from the repo-intel cache, <200 ms,
      zero LLM calls).
