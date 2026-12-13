---
name: workflow-retro
description: Runs a retrospective of a finished multi-agent run (/run-plan, a spec flow, a Workflow tool script, a chain of subagents) in three phases (metrics, analysis, recommendations) and appends one summary line to docs/retros/ledger.md so runs can be compared over time. Use when the user types /workflow-retro or asks for a retro of the agents or the workflow, how the run went, what it cost or where the tokens went ("retro", "workflow retro", "how did the agents do", "ретро", "ретроспектива агентов", "сколько токенов потратили агенты", "як пройшов workflow", "скільки коштував прогін"). Proposes changes to agents and skills but never edits them. Not for insights about product code, which belong to engineering-insights.
---

# Workflow retro

Looks back at one multi-agent run and turns what happened into concrete changes to the agents,
skills and briefs. It measures first, then explains, then recommends, because a recommendation
without a number behind it is a guess. The skill proposes changes and never edits an agent or a
skill file itself: the user decides which change is worth making, and an edit made mid-retro would
also change the next run's baseline without anyone noticing.

Write the report in the language of the user's last message. Write the ledger line in English,
whatever language the conversation uses; keep identifiers and file paths as they are.

## Phase 1: metrics

Pick the mode from how the skill was called.

**In-context (default).** Use what is already in this conversation. Every finished subagent left a
task notification whose `<usage>` holds `subagent_tokens`, `tool_uses` and `duration_ms`; the
Agent and SendMessage calls give the agent types, the launch order and every resume. This is
free, but it has no input / cache split, no per-tool counts and no failures, so fill those cells
with "n/a (run --deep)" instead of estimating them. Mark every number you derived yourself (a sum,
a ratio) as an estimate.

**Deep (`/workflow-retro --deep`, or when the user asks for exact numbers).** Run the script, which
parses the journals on disk deterministically:

```bash
node .claude/skills/workflow-retro/scripts/retro.mjs [--session <id>] [--prices '<json>'] [--useful <n> --useful-label <spec|finding|...>] [--json]
```

- It reads `~/.claude/projects/<cwd with non-alphanumerics as "-">/<session>.jsonl` and
  `<session>/subagents/agent-*.jsonl`. Without `--session` it takes the newest session of this
  project, which is normally the current one. `--project-dir` overrides the folder.
- Prices: the script ships no price table, because prices change. Load the `claude-api` skill,
  take the current per-model prices from it, and pass them in USD per million tokens, keyed by
  model id or a prefix of it:
  `--prices '{"claude-opus-5-5":{"input":5,"output":25,"cache_write":6.25,"cache_read":0.5}}'`
  (the numbers here only show the shape). Without `--prices`, every cost is "n/a"; say so, and do not
  fill in a cost yourself.
- `--useful <n> --useful-label <label>` gives cost per useful output ($/spec, $/finding). Count the
  useful outputs from the conversation (specs written, findings that survived review) and say how
  you counted.
- Quote the script's numbers verbatim. If a number looks wrong, say so next to it; do not correct
  it by hand.

What the numbers mean:

| Metric | Definition |
|---|---|
| Tokens | input, cache write (cache_creation), cache read, output; one API response counted once |
| Cache efficiency | cache_read / (input + cache_creation + cache_read) |
| Active time | an agent's span minus the idle time between a hand-back and its resume |
| Workflow window | first subagent launch to the last subagent journal line |
| Parallelism factor | sum of subagent active time / workflow window; 1.0 is serial |
| Critical path | the subagent with the most active time |
| Resumes | SendMessage calls addressed to the agent (by id or launch name) |
| Duplicated reads | a file path Read more than once, by one agent or several |
| Failures | `api_error` (failed API call), `tool_denied` (hook or permission rule), `tool_error` (the tool ran and failed), `blocked_on_human` (AskUserQuestion, or a call the user rejected) |

## Phase 2: analysis

Read the metrics against the conversation and answer, citing a number or a message for each point:

- What was hard (most active time, most failures, most resumes) and what went easily.
- What information was duplicated: the duplicated reads, and context that the coordinator passed
  to several agents in full.
- What was missed: a question asked after the work started, a requirement found late.
- Round-trips: count the clarifications and corrections sent to each agent. More than one or two
  means the brief was under-specified; name what the brief lacked.
- Delegation: was each task given to the right agent type, and did each agent stay inside the paths
  it owned? Compare "Files written per agent" with the plan's owned paths or the brief; a write
  outside them is scope drift.
- Missing-tool friction: an agent told to do something it had no tool for (a `tool_denied`, a
  read-only agent asked to write, an agent handing a command back to the coordinator).

## Phase 3: recommendations

Each recommendation is one concrete action with its evidence and the metric it should move. The
useful shapes are:

- change agent X's prompt or tool list at `file:line`;
- pre-read file Y once and pass excerpts to the agents that need it;
- merge agents A and B, or split agent C;
- raise or lower the concurrency;
- run task Z on a cheaper model.

Rank them by expected saving, at most five. A recommendation without a number or a message behind
it is left out. Hand the list to the user and stop there: the edits are theirs to approve.

## Report template

```markdown
## Workflow retro: <label>

### Metrics
<the script's Markdown in --deep mode, quoted as printed; in-context mode, the same table with
"n/a (run --deep)" where a value is unknown>

### Launch order
<agent, type, launched at, resumes>

### Analysis
- Hard: ...
- Easy: ...
- Duplicated: ...
- Missed: ...
- Round-trips: ...
- Delegation and scope: ...
- Missing tools: ...

### Recommendations
1. <action> at <file:line>. Evidence: <number or message>. Expected effect: <metric>.

### Ledger line
<the line appended to docs/retros/ledger.md>
```

## Ledger

After the report, append the summary line. It is the only file this skill writes, and one line per
run is what makes a trend visible between runs:

```bash
node .claude/skills/workflow-retro/scripts/retro.mjs --session <id> [--prices '<json>'] \
  --ledger docs/retros/ledger.md --label "<workflow name>" --recommendation "<top recommendation, one line>"
```

The script writes the header when the file is absent or empty, then the one line, and cuts the
recommendation at 200 characters. It refuses, writing nothing, any path that is not a `.md` file
directly in `docs/retros/` of the git repository (so `AGENTS.md`, `.claude/**` and every other
instruction file are out of reach), a symlink anywhere on the path (the file or any folder above it, inside
or outside the repository, dangling or not), a target that is not a regular file, and any run
outside a git repository. In in-context mode, run this command anyway: the ledger
numbers come from the journals, so the trend stays comparable.

## Rules

- Never print prompt text, messages, tool inputs or tool output in the report: they can hold
  secrets and they make the report long. From tool inputs and journals the script prints only the
  file paths of Read/Edit/Write calls and each subagent's description, type and name (from the
  Agent tool input and the subagent meta file), all passed through its cell escaping; keep the
  analysis at that level and paraphrase a message instead of quoting it.
- Never edit an agent, a skill, a hook or a settings file from this skill. Propose the change.
- Insights about the product code (a gotcha in the server, a test quirk) are not part of the retro.
  Hand them to the `engineering-insights` skill, which owns the module `INSIGHTS.md` files.
- Mark every estimate as an estimate, and every value the script could not compute as "n/a".
