# Workflow retro ledger

One line per `/workflow-retro` run, appended by `.claude/skills/workflow-retro/scripts/retro.mjs --ledger`.
Compare runs of the same workflow to see whether a change to an agent paid off.

| Date | Workflow | Agents | Total tokens | Cost | Cache % | Resumes | Top recommendation |
|---|---|---:|---:|---:|---:|---:|---|
| 2026-12-07 | plan-project-context | 1 | 16,320,247 | $7.96 | 97.0% | 1 | State the agent-bash-guard rules \(no $, backticks, redirection such as 2>/dev/null, parentheses or newlines\) in the implementation-planner prompt: 24 Bash refusals, 21 of them for these characters |
