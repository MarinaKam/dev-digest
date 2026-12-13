---
name: engineering-insights
description: "Records and reads engineering insights in the INSIGHTS.md of the touched module (client, server, repo-intel, reviewer-core, mcp-server, e2e, evals). Invoke it FIRST, before exploring any code, when the user reports a discovery or asks to keep one: 'found out why', 'write this down', 'remember this', 'so we do not step on it again', 'запиши', 'зафиксируй', 'зафіксуй', 'щоб не наступати знову'. Invoke it yourself, without being asked, the moment work shows something the code does not (a gotcha, a dead end, a library quirk, a recurring error and its fix) and before the pull request of any code change; also at the start of a code task to read the file, at session end ('wrap up', 'retro'), and on /engineering-insights. Not for a question or a request to explain a topic. Append-only, never duplicates."
---

# Engineering Insights

Read the **INSIGHTS.md of the module the work touches** before starting, and capture each durable
engineering insight there so the next session does not relearn it. Add only what is new and
substantial. Never overwrite.

## Where to read and write (module routing)

Use the file of the package the work actually touched; the deepest match wins:

| Work touched | File |
|---|---|
| client (`@devdigest/web`) | `client/INSIGHTS.md` |
| server (`@devdigest/api`), outside repo-intel | `server/INSIGHTS.md` |
| `server/src/modules/repo-intel/` | `server/src/modules/repo-intel/INSIGHTS.md` |
| reviewer-core | `reviewer-core/INSIGHTS.md` |
| mcp-server | `mcp-server/INSIGHTS.md` |
| e2e | `e2e/INSIGHTS.md` |
| evals | `evals/INSIGHTS.md` |
| spans several packages | the part relevant to each, in each file |
| pure root config / CI only | usually not a module insight — skip it |

Never write insights into this SKILL.md itself.

## Read first (start of every task)

Right after the user's first request, before any other work, read the `INSIGHTS.md` of every
module the task touches or discusses, and apply what it says.

## When the user reports a discovery

"I found out why X happened, write it down" already holds the insight. Do not investigate the
topic again: read the module's `INSIGHTS.md`, look up the one `file:line` that proves the
insight, and append the entry. If you cannot write (a read-only session), return the exact
entry, its file and its section.

## What counts (the 7 sections)

Each `INSIGHTS.md` has fixed sections — append each entry under the right one:

- **What Works** — an approach or solution that worked here.
- **What Doesn't Work** — dead ends and antipatterns, with the reason they failed.
  **Highest-value section, most often skipped — prioritize it.**
- **Codebase Patterns** — conventions and architectural decisions.
- **Tool & Library Notes** — dependency quirks and gotchas.
- **Recurring Errors & Fixes** — an error you would hit again, plus the fix.
- **Session Notes** — dated session summaries (use a `### YYYY-MM-DD` subheading).
- **Open Questions** — what is still unresolved.

## Concrete, not banal

Test before writing: **"If this were obvious to anyone reading the code, don't write it."**

| ❌ Noise | ✅ Useful (actionable cold) |
|---|---|
| "Promises can be tricky" | "`Promise.all()` on the ingest pipeline times out after 30 items — use `Promise.allSettled()` in batches of 10" |
| "be careful with context enrichment" | "context enrichment is best-effort: on unindexed/error, omit the section, never throw — `server/...:NN`" |

## Entry format

Append a bullet under the matching `##` section:

```
- **YYYY-MM-DD** — <concrete, actionable insight>. Evidence: `path/file.ts:NN`.
```

Session Notes instead group under a dated subheading:

```
### YYYY-MM-DD
- <what the session accomplished / decided, one line per point>
```

## Workflow

Copy this checklist and work through it:

```
- [ ] 1. Gate check — was this session substantial?
- [ ] 2. Read the touched module's INSIGHTS.md
- [ ] 3. Draft ≤5 candidates, ranked by signal
- [ ] 4. Dedup against what's already there
- [ ] 5. Append automatically (append-only)
- [ ] 6. One-line summary
```

1. **Gate check.** Did the session produce something substantial — a problem solved, a decision
   made, a non-obvious discovery? If not → **write nothing** and stop.
2. **Read first.** Open the touched module's `INSIGHTS.md` before drafting anything.
3. **Draft ≤5 candidates**, ranked by signal (user corrections and gotchas highest; nice-to-know
   patterns lowest). Each candidate = the exact proposed line + its target section + `file:line` evidence.
4. **Dedup.** Drop any candidate already covered by an existing entry. If reality contradicts an
   old entry, add a new dated note that supersedes it — never edit the old one.
5. **Append** the survivors (automatic mode — no approval prompt). If nothing substantial survives
   gate + dedup, write nothing.
6. **Summary.** One line: what was written, to which file, what was skipped.

Run this workflow when an insight appears mid-session, and always once more before the final
answer of the session.

## Non-destructive write contract (hard rule)

This skill is **append-only** and must never clobber existing content:

- **Re-read the target `INSIGHTS.md` immediately before writing** — its state may have changed
  since the session started.
- **Insert with an anchored `Edit`** that adds the new bullet under the correct `##` heading.
  **Never use the `Write` tool on an existing `INSIGHTS.md`** — `Write` replaces the whole file
  and would destroy prior content.
- **Preserve verbatim** the `# <module> — insights` header, the preamble, every section heading,
  and every entry already in the file. New content is only ever *added*.
- **Corrections are additive** — supersede a wrong entry with a new dated note; do not rewrite or
  delete the old one.
- **Idempotent** — if an equivalent entry already exists, skip it (no duplicate, no rewrite).

## Maintenance (not per-session)

Append-only keeps the file growing, so keep it lean out of band: a human prunes monthly (fixed
bugs, duplicates, never-needed entries), aims for ~30 high-value entries per file before splitting
into domain files, and treats the file as a reviewed draft — spot-check it, since an incorrect
entry propagates to every future session until corrected.
