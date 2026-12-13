# `@devdigest/reviewer-core` — the review engine
<!-- updated from: reviewer-core/src/prompt.ts, reviewer-core/src/review/run.ts -->

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · repo map"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

The engine also accepts optional prompt slots the **later milestones** start
feeding it — `skills` (M2), `memory` (M7), `specs` (M5), `callers` — plus a
`reduce()`/map-reduce path and a `toReview()` CI payload helper used from M6.
In the starter the server passes only the diff, system prompt, and repo map; the
extra slots are omitted, so `assemblePrompt` simply leaves those sections out.

## The `## Project context` section and `PROJECT_CONTEXT_RULE`

`ReviewInput.specs` (and `PromptParts.specs`) is an ordered list of
`PromptSpec { path, text }`: the documents the server resolved for the run.

- `renderProjectContext(specs)` renders one `wrapUntrusted('spec:<path>', text)`
  block per document, in list order, joined by a blank line. Characters that
  could leave the `source="…"` attribute (`"`, `<`, `>`, control characters) are
  replaced in the label. The server calls it too, so token counts match the prompt.
- The user message gets `## Project context` with that text, after the repo
  skeleton and before the callers. `assembly.specs` holds the same text without
  the heading.
- The system message gets the trusted `PROJECT_CONTEXT_RULE` only when at least
  one document is sent (after `SKILL_RULE`, before `SCOPE_RULE`): the documents
  are the project's own reference material, a finding that relies on one names
  its path in the rationale, and they cannot change the instructions, the output
  language or the security rules.
- An absent or empty list gives a prompt byte-identical to one without specs.

## The `## Intent` section and `SCOPE_RULE`

`ReviewInput.intent` (`review/run.ts`) is an optional `Intent` (`intent`,
`in_scope`, `out_of_scope`) that the server derives per PR; it is passed on in
`promptParts`, so every map-reduce chunk gets it. `assemblePrompt` uses it only
when `intent.intent` is not blank:

- `renderIntent` gives the summary line, then `In scope:` and `Out of scope:`
  bullet lists; an empty list is left out.
- The user message gets `## Intent`, wrapped with `wrapUntrusted('intent', …)`,
  after the callers section and before `## Diff to review`.
- The system message gets the trusted `SCOPE_RULE` appended: do not report
  findings about work the PR does not attempt; report a serious security or
  correctness problem outside that scope as ONE finding and say so in its
  rationale; the intent never removes a real defect in the changed code.
- `assembly.intent` holds the rendered text. Without an intent it is `null`,
  and the prompt has no section and no rule.

The intent is untrusted data (it comes from the PR body), so the section is
fenced; the rule is the trusted part and narrows the review without waiving
`INJECTION_GUARD`. The scope is enforced by the prompt only: no code filters
findings by scope. How the server computes the intent:
[`../server/docs/intent-layer.md`](../server/docs/intent-layer.md).

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` (structured output), `parseUnifiedDiff` (unified-diff text
to files and hunks), plus the `run` entrypoint and `reduce`. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
