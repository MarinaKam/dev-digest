# L03 mentor follow-ups — Development Plan

## Overview

Three follow-ups to the mentor's review of the L03 homework pull request.

- **A. Agent set.** Add `brainstorm` (compares options before a plan, read-only)
  and `security-reviewer` (finds exploitable problems in changed code and rates
  them, read-only). With the seven existing agents they close the pipeline, and
  security review stops being an implied side duty of `architecture-reviewer`.
- **B. Intent step in the run log.** Today the Live Log of a run shows only
  `Intent loaded from cache (...)`, `Intent ready (...)` or
  `Intent unavailable — <reason>`, plus a bare `intent: classified` line whose
  data the UI never shows. After this change every outcome names the model
  (or says no model was called), the token estimate against the full diff, and
  each intent source as kind, reference and status with its reason. No source
  text, no diff text, no secret.
- **C. Prompt security.** The new `security-reviewer` gets a section on prompts
  and model calls, runs a read-only audit of the two prompt builders, the
  prompt-assembly logging and the parsing of model output, and small, clear
  fixes follow. Anything larger becomes a written follow-up spec, not code.

This is a small follow-up: 8 tasks, 4 phases.

## Requirements

- R1 (A): `.claude/agents/brainstorm.md` exists. Frontmatter: `name: brainstorm`,
  a `description` that starts with "Use proactively", `model`, an explicit
  `tools` list without `Write`, `Edit`, `NotebookEdit`; `disallowedTools`
  containing `Write, Edit, NotebookEdit, Agent, Skill`; a `PreToolUse` Bash hook
  `agent-bash-guard.mjs read` when Bash is listed; only skills that exist under
  `.claude/skills/`. Body: `# Title` → `## Hard rules` → method →
  `## Output format`. The output has 2–4 options, each with implementation,
  rollback and maintenance cost, a recommendation, and open questions each with
  a default. "Defer / leave as is" is always weighed as one option.
- R2 (A): `.claude/agents/security-reviewer.md` exists with the same frontmatter
  conventions, preloads the `security` skill, judges only the changed code,
  reports `file:line` evidence, severity `CRITICAL | HIGH | MEDIUM | LOW` with
  the attacker-controlled input traced from source to sink, and never edits
  files (no `Write`/`Edit`/`NotebookEdit` in its tools; Bash only through
  `agent-bash-guard.mjs read`).
- R3 (C-a): `security-reviewer.md` has a section on prompts and model calls:
  prompt injection from untrusted content (OWASP LLM01), sensitive information
  disclosure through prompts, outputs or logs (LLM02), system-prompt leakage
  (LLM07), secrets or tokens entering a prompt or a log, and handling of model
  output (LLM05). It names the DevDigest controls to check against:
  `wrapUntrusted`, `INJECTION_GUARD`, `groundFindings`, `SecretsProvider`,
  `redactSecrets`, the `prompt: assembled` log that carries sizes and hashes
  only.
- R4 (A): `.claude/agents/README.md` has a table row and a section for both new
  agents, and the workflow diagram names all nine agents in the order of
  decision D3. The anti-patterns table names the two new read-only agents where
  it lists the read-only agents and the Bash guard profiles.
- R5 (A): `architecture-reviewer.md` no longer implies a security duty: the
  `security` skill preload is removed, and a hard rule sends exploitability,
  injection, auth and secret-leak questions to `security-reviewer`. The
  structural rule `secrets-via-provider` stays: it is a written rule from
  `server/AGENTS.md` "Gotchas" about where a secret is read, not an exploit
  review.
- R6 (A, C-a): the prose of the new agent bodies and of every changed passage
  in `.claude/agents/` reads as written by a person for a capable colleague:
  plain explanatory sentences that give the reason behind a rule, no
  "You are an expert …" persona line, no ALL-CAPS MUST/NEVER/CRITICAL walls
  (severity names such as `CRITICAL` used as values are fine), no emoji, no long
  lists of bare absolutes. Source: Anthropic prompting best practices (to be
  cited by the researcher's report; the coordinator passes the citations to
  the implementer of T1).
- R7 (B): for a **stored intent** the Live Log says that no model was called and
  that the stored intent does not record its model, then the confidence and
  scope counts, then one sources line.
- R8 (B): for a **fresh classification** the Live Log names `provider/model`
  (plus the model id the provider reported, when it differs), the estimated
  classifier input tokens, the full-diff tokens and the saving, the tokens the
  provider reported, and one sources line.
- R9 (B): on **failure** the Live Log names the attempted `provider/model`
  (or says the model was not resolved) and the reason.
- R10 (B): the sources line lists each source as `kind ref status` plus
  `(reason)` when unavailable, at most `INTENT_LOG_MAX_SOURCES` (10) entries and
  then `+N more`. An `external_url` reference loses its userinfo, query and
  fragment; every reference and reason is one line (control characters and
  newlines become a space) and is capped in length. No line contains the PR
  body, a source's text, any diff line or a secret.
- R11 (B): the Live Log no longer shows the bare `intent: classified` line on
  the run path; the structured record moves to the `data` of the tokens line,
  so the stdout mirror keeps every field.
- R12 (B): unit tests cover the pure formatter and `ensureForRun` for cache hit,
  fresh classification and failure, and assert that a diff line, the PR body,
  a source text and a token-shaped secret never appear in any logged message.
- R13 (C-b): a security audit of the prompt path is recorded in the T5 result:
  findings with `file:line`, severity and exploitability, or "no findings".
- R14 (C-c): every audit finding that is small and clear is fixed with a
  regression test; every other finding is written to
  `server/specs/006-prompt-security-followups.md` and not coded.
- R15: `server/` and `reviewer-core/` checks stay at baseline: typecheck clean,
  lint with no new error or warning, `lint:arch` clean, unit tests green.

## Affected modules & contracts

- `.claude/agents/` — two new agent files, `README.md`, `architecture-reviewer.md`.
- `server/src/modules/intent/` — new pure file `run-log.ts`; `service.ts`
  inside `ensureForRun` and the adapter at the end of the file only.
- `server/docs/intent-layer.md` — the run-log lines and the logging section.
- `reviewer-core/src/prompt.ts`, `server/src/modules/intent/prompt.ts`,
  `reviewer-core/src/output/to-review.ts` — only if the audit (T5) finds a small
  fix there.
- Contracts: **no change.** No edit to `@devdigest/shared`, no migration (see
  decision D1).

## Architecture changes

- `server/src/modules/intent/run-log.ts` — domain ring (a pure file like
  `helpers.ts`): formats the Live Log lines from plain values. It imports only
  types from `@devdigest/shared` and `./types.js`, and `stripUrlCredentials`
  from `../_shared/repo-url.js` (domain, allowed by
  `no-import-from-a-sibling-module`). It does not import `src/platform/`. It is a
  new file so that it does not collide with `helpers.ts`, which the parallel
  branch `fix/intent-followups` edits.
- `server/src/modules/intent/service.ts` — application ring. `ensureForRun`
  emits the new lines; the adapter `asLogger` at the end of the file becomes a
  recording adapter that keeps the `intent: classified` record for
  `ensureForRun` instead of forwarding it as a bare Live Log line. `compute()`,
  `recompute()`, `resolveModel()` and the imports are not edited.

```mermaid
flowchart LR
  T1[T1 agents A + C-a] --> T5[T5 prompt audit, security-reviewer]
  T2[T2 intent run log] --> T3[T3 tests for B, test-writer]
  T5 --> T4[T4 prompt fixes or follow-up spec]
  T2 --> T6[T6 architecture-reviewer]
  T3 --> T6
  T4 --> T6
  T2 --> T7[T7 security-reviewer on B and T4]
  T3 --> T7
  T4 --> T7
  T6 --> T8[T8 plan-verifier]
  T7 --> T8
```

T1 and T2 start together. T3 needs T2's code; the audit T5 needs the new agent
file from T1. T4 waits for the audit. The two reviewers run in parallel once
all code exists; `plan-verifier` goes last so it can quote the review results.
(Task ids follow the order the coordinator gave; T5 runs before T4.)

## Brief repeated in every task (hard rules)

- No browser, no `curl` writes, no seed, migrate or SQL against
  `localhost:3000`, `localhost:3001` or the development database. Verify with
  package checks only.
- Never edit a lock file. Never install a package. No new dependency.
- Do not stage or commit. No worktrees.
- Do not run `biome lint --write`. Fix only the lines you touched.
- Do not touch files outside your Owned paths. Another agent, or the session on
  `fix/intent-followups`, may be editing them.

## Phased tasks

### Phase 1 — Agents and intent run log (parallel: T1, T2)

#### T1 — Add `brainstorm` and `security-reviewer`, update the map
- Action:
  1. Read every file in `.claude/agents/` and copy their conventions exactly.
  2. Create `.claude/agents/brainstorm.md`. Frontmatter: `name: brainstorm`;
     `description` "Use proactively before planning a change that has more than
     one reasonable approach …" (keep it short: every description loads in
     every session); `model: opus`; `tools: Read, Glob, Grep, Bash, WebSearch,
     WebFetch`; `disallowedTools: Write, Edit, NotebookEdit, Agent, Skill`;
     `maxTurns: 30`; skills `onion-architecture`, `frontend-architecture`,
     `typescript-expert`, `security`; the `PreToolUse` Bash hook
     `agent-bash-guard.mjs read` as in `researcher.md`. Body: what it is for and
     why it is read-only; Hard rules (no files written, no live app, web
     lookups bounded like `researcher`, every claim about this repo has a
     `path:line`, every web claim a URL); method (restate the problem and the
     done-criterion, read the touched package `AGENTS.md`/`INSIGHTS.md`, find
     the existing pattern, build 2–4 options with "defer / leave as is" always
     weighed); `## Output format` with a fixed block: problem, constraints read,
     options table (option, how, implementation cost, rollback cost,
     maintenance cost, main risk, evidence), recommendation with the reason,
     open questions each with a default, what the planner should take over.
  3. Create `.claude/agents/security-reviewer.md`. Frontmatter:
     `name: security-reviewer`; `description` "Use proactively after a change and
     before a PR to find exploitable security problems in the changed code …";
     `model: opus`; `tools: Read, Glob, Grep, Bash`;
     `disallowedTools: Write, Edit, NotebookEdit, Agent, Skill`; skills
     `security`, `typescript-expert`, `fastify-best-practices`,
     `drizzle-orm-patterns`, `react-best-practices`; Bash hook
     `agent-bash-guard.mjs read` (for `git diff`/`git log` to find the change).
     Body: scope is the changed code only, a pre-existing problem in untouched
     code is reported once under a separate heading and not rated; the
     `security` skill is written for Express/Mongo, so the body maps it to this
     stack (Fastify routes with Zod, Drizzle/Postgres, workspace scoping as the
     access-control rule from `server/AGENTS.md`, `SecretsProvider`,
     `redactSecrets`, the safe text fetcher for SSRF, clone paths for
     traversal, Next.js client). Method: find the change, trace each
     attacker-controlled input (PR title/body/diff, linked issues and files,
     request params, model output) to its sink, check the upstream control,
     rate only what is exploitable. Severity `CRITICAL | HIGH | MEDIUM | LOW`
     with the skill's criteria; medium-confidence items go to "Needs manual
     verification", not to findings. A section "Prompts and model calls" (R3).
     `## Output format`: scope, file set, findings table (severity, category,
     `file:line`, source → sink trace, exploit scenario, suggested fix in words,
     confidence), needs manual verification, pre-existing (not rated), not run,
     verdict `pass | blocked` (blocked on any CRITICAL or HIGH).
  4. `architecture-reviewer.md`: remove `security` from `skills:`; add one hard
     rule, written as a reason, that exploitability, injection, auth and secret
     leaks belong to `security-reviewer`; keep `secrets-via-provider`.
  5. `README.md`: two table rows and two sections ("What it does", "Skill
     routing", "Permissions", "Based on" with the Anthropic prompting source and
     OWASP Top 10 for LLM Applications 2025), the workflow diagram per D3, the
     anti-patterns row on read-only tools and Bash guard profiles, the
     `architecture-reviewer` skill routing line without `security`.
  6. Prose style per R6 in every new or changed passage. Do not rewrite
     untouched passages of existing agents.
- Module: `.claude/agents`
- Type: config (agent definitions; no package code)
- Skills to use: security, engineering-insights (none of the package skills
  apply; the style source is the researcher's report)
- Owned paths: `.claude/agents/brainstorm.md`,
  `.claude/agents/security-reviewer.md`, `.claude/agents/README.md`,
  `.claude/agents/architecture-reviewer.md`
- Depends-on: none
- Known gotchas: a new agent file is picked up by the running session; an edit
  to an already-loaded agent (`architecture-reviewer`) needs a session restart
  before it takes effect (README "Adding a new agent", step 7). Do not add
  `memory:` to a read-only agent: it enables Write and Edit. A listed skill must
  not set `disable-model-invocation: true` (`security` does not). The Bash guard
  refuses `$`, backticks, redirection, `;`, unquoted globs and brackets: the
  example commands in the agent bodies must pass it. Do not edit
  `docs/plans/new-subagents-test-arch-plan-doc.md` (a historical plan).
- Risk: low
- Acceptance:
  - `grep -c "^name: brainstorm$" .claude/agents/brainstorm.md` prints `1`;
    `grep -c "^name: security-reviewer$" .claude/agents/security-reviewer.md`
    prints `1`.
  - `grep -n "^tools:" .claude/agents/brainstorm.md .claude/agents/security-reviewer.md`
    shows no `Write`, `Edit` or `NotebookEdit`; `grep -n "agent-bash-guard.mjs\" read"`
    finds one hook line in each file.
  - `grep -n -e "- security" .claude/agents/security-reviewer.md` finds the skill;
    `grep -c -e "- security" .claude/agents/architecture-reviewer.md` prints `0`.
  - `grep -n -e "LLM01" -e "LLM02" -e "wrapUntrusted" .claude/agents/security-reviewer.md`
    finds all three.
  - `grep -c -e "brainstorm" -e "security-reviewer" .claude/agents/README.md`
    is at least 6 (two rows, two sections, diagram, anti-patterns row).
  - `grep -n -e "You are an expert" -e "MUST" -e "NEVER" .claude/agents/brainstorm.md .claude/agents/security-reviewer.md`
    prints nothing.
  - `cd .claude/hooks && node --test agent-bash-guard.test.mjs` still passes
    (no hook file is changed; this proves nothing else broke).

#### T2 — Intent run log: model, tokens and sources for every outcome
- Action:
  1. Create `server/src/modules/intent/run-log.ts` (pure, no I/O, no `await`):
     - `INTENT_LOG_MAX_SOURCES = 10`, `INTENT_LOG_MAX_TEXT = 200`.
     - `oneLine(text, max)`: control characters, CR and LF become a space,
       runs of spaces collapse, the result is cut at `max` with `…`.
     - `safeRef(source)`: for `external_url`, `stripUrlCredentials`, then drop
       the query and fragment (on a parse failure keep the text before the first
       `?` or `#`); every ref goes through `oneLine`.
     - `formatIntentSources(sources)` →
       `Intent sources — 2/3 used: github_issue acme/api#12 used; repo_file docs/a.md used; external_url https://example.com/spec unavailable (external URLs are never fetched)`,
       capped at 10 entries then `; +N more`; with none:
       `Intent sources — none linked in the PR description`.
     - `formatIntentCached({ confidence, inScope, outOfScope })` →
       `Intent loaded from cache — no model call (the stored intent does not record its model); confidence high, 3 in scope, 1 out of scope`.
     - `formatIntentReady({ choice, reportedModel, confidence, inScope, outOfScope })` →
       `Intent ready — model openai/gpt-4.1-mini; confidence high, 3 in scope, 1 out of scope`;
       when `reportedModel` differs from `choice.model`, the model part is
       `openai/gpt-4.1-mini (provider reported gpt-4.1-mini-2025-04-14)`.
     - `formatIntentTokens(record | undefined)` →
       `Intent tokens — classifier input ~1180 vs full diff ~18400 (saved 17220, 94%); provider reported 1201 in / 210 out`;
       with no record:
       `Intent tokens — not measured for this run (it joined a classification already in progress)`.
     - `formatIntentFailed({ choice | undefined, reason })` →
       `Intent unavailable — model openai/gpt-4.1-mini; reason: <oneLine(reason)>`,
       or `model not resolved` when `choice` is undefined.
     - `safeSourcesForLog(sources)`: `{ kind, ref: safeRef, status, reason: oneLine }[]`
       for the `data` field.
  2. In `server/src/modules/intent/service.ts`, `ensureForRun` only:
     - declare `let choice: FeatureModelChoice | undefined` before `try`
       (the type is already imported);
     - cache hit: `runLog.info(formatIntentCached(...))`, then
       `runLog.info(formatIntentSources(stored.context.sources), { sources: safeSourcesForLog(...) })`;
     - fresh: `choice = await this.resolveModel(workspaceId)`; build a recording
       adapter, pass it to `computeOnce` in place of `asLogger(runLog)`; then log
       `formatIntentReady`, `formatIntentTokens(record)` with `data` = the
       record with `sources` replaced by `safeSourcesForLog`, and
       `formatIntentSources(report.sources)`;
     - `catch`: `runLog.info(formatIntentFailed({ choice, reason }))`.
     - Replace `asLogger` at the end of the file with a recording adapter that
       keeps the object of an `info(obj, 'intent: classified')` call and drops
       nothing else silently (other levels still forward to `runLog.info`).
       `asLogger` has no other caller.
     Do not edit `get`, `recompute`, `resolve`, `computeOnce`, `resolveModel`,
     `compute` or the import block: `fix/intent-followups` changes the imports
     (line 9), `recompute` (≈ lines 67–76) and `resolveModel` (≈ line 147).
  3. Update `server/docs/intent-layer.md` "In a review run" (the bullet list of
     Live Log lines and the `asLogger` paragraph) and "Logging" (on the run
     path the record is the `data` of the `Intent tokens` line, not a bare
     line). Add a dated entry to `server/INSIGHTS.md`: the Live Log renders only
     `msg`; `data` reaches the SSE event and stdout but is dropped by
     `RunLogger.logFor` and by the drawer (`client/.../RunTraceDrawer/helpers.ts:13,18`),
     so a fact the user must see goes into the message text.
- Module: `server/src/modules/intent`
- Type: backend
- Skills to use: onion-architecture, typescript-expert, security,
  fastify-best-practices (logging), engineering-insights
- Owned paths: `server/src/modules/intent/run-log.ts`,
  `server/src/modules/intent/service.ts` (only `ensureForRun` and the adapter
  at the end), `server/docs/intent-layer.md`, `server/INSIGHTS.md`
- Depends-on: none
- Known gotchas: the Live Log and the persisted trace show `msg` only
  (`server/src/platform/run-logger.ts:95`); `IntentContext` has no model field,
  so the cache line cannot name the model without a contract change (D1);
  `computeOnce` shares an in-flight promise per PR, so on the run path the
  record may belong to another caller and never reach this logger (handled by
  the "not measured" line); a reference comes from the attacker-controlled PR
  body (newlines, query-string tokens); `server/INSIGHTS.md` is also appended
  on `fix/intent-followups`, so append a new entry, never edit one.
  `pnpm lint:arch` after the import change.
- Risk: medium (merge overlap with `fix/intent-followups` in `service.ts`)
- Acceptance (in `server/`):
  - `pnpm typecheck` exits 0.
  - `pnpm lint` reports 0 errors and no more than the baseline 169 warnings
    and 2 infos.
  - `pnpm lint:arch` prints `no dependency violations found`.
  - `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes (383 or more).
  - `git diff main -- src/modules/intent/service.ts` touches no line of
    `recompute`, `resolveModel`, `compute` or the import block.

### Phase 2 — Tests for B and the prompt audit (parallel: T3, T5)

#### T3 — Tests for the intent run log (test-writer)
- Action: create `server/test/intent-run-log.test.ts` (not
  `intent-service.test.ts`, which `fix/intent-followups` adds).
  1. Pure formatter: each `format*` function with fixed input → the exact
     string from T2; `+N more` after 10 sources; an `external_url` with
     `https://user:pw@host/p?token=ghp_…#x` → `https://host/p`; a ref or reason
     with `\n` stays one line; the length cap.
  2. `ensureForRun` with a `Container` stand-in cast `as unknown as Container`
     (fields used: `reviewRepo.getPull/getRepo/getIntent/upsertIntent`,
     `featureModelOverride`, `tokenizer`, `llm`, `git`), `MockLLMProvider` from
     `src/adapters/mocks.ts`, and a recording `runLog` (`info(msg, data)`
     pushes both):
     - cache hit: messages include "no model call" and the sources line; no
       `llm` call;
     - fresh: messages include `provider/model`, `classifier input ~`,
       `full diff ~` and the sources line; the bare `intent: classified` is
       not a message;
     - failure (the mock LLM throws): one message with the attempted
       `provider/model` and the reason; `ensureForRun` resolves `undefined`.
  3. Leak assertions over every message and `JSON.stringify(data)`: none
     contains a marker line put into the diff (`+SECRET_DIFF_LINE`), the PR body
     marker, a source text marker, or a `ghp_` token placed in a URL query.
  Each test names the defect it catches; show that at least the "fresh" and
  the leak test fail on the code before T2 (`git stash` is not allowed: reason
  from the old messages in `git show main:server/src/modules/intent/service.ts`).
- Module: `server/test`
- Type: backend
- Skills to use: fastify-best-practices, onion-architecture, typescript-expert,
  security, engineering-insights
- Owned paths: `server/test/intent-run-log.test.ts`
- Depends-on: T2
- Known gotchas: unit tests must not touch a database (no `.it.test`);
  `featureModelOverride` returns `undefined` so the default from
  `FEATURE_MODELS` applies; `resolveSources` reads issues through
  `container.git` (use `MockGitClient` or a body without links where the test
  does not need sources). Missing doubles are reported, not added to
  `mocks.ts`. Do not append to `server/INSIGHTS.md` (T2 owns it in this plan;
  T4 runs at the same time): put candidates in the result.
- Risk: low
- Acceptance (in `server/`): `pnpm exec vitest run test/intent-run-log.test.ts`
  passes; `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes; `pnpm typecheck`
  exits 0; `pnpm lint` adds no error and no warning.

#### T5 — Prompt-path security audit (security-reviewer, read-only)
- Action: run `security-reviewer` on this file set, as code to review in full
  (not a diff): `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`,
  `reviewer-core/src/output/to-review.ts`, `reviewer-core/src/grounding.ts`,
  `server/src/modules/intent/prompt.ts`, `server/src/modules/intent/sources.ts`,
  `server/src/modules/reviews/run-executor.ts` (`logPrompt` and the
  `onPromptAssembled` wiring). Ask for findings in the agent's output format,
  each sorted into "small and clear fix" or "needs a spec". The result is
  passed into T4 verbatim.
- Module: reviewer-core, server intent and reviews
- Type: core
- Skills to use: security (preloaded by the agent)
- Owned paths: none (read-only)
- Depends-on: T1
- Known gotchas: the agent is new; it loads in the running session without a
  restart. `fix/intent-followups` adds `reviewer-core/test/prompt-intent.test.ts`
  and `run-intent.test.ts`: not in scope. The audit must not repeat as findings
  the controls already present (`wrapUntrusted` on every untrusted section,
  `INJECTION_GUARD`, hunk headers only for the classifier).
- Risk: low
- Acceptance: the result has the `security-reviewer` output block with a
  verdict and, per finding, `file:line`, severity and a source → sink trace,
  or "No findings."

### Phase 3 — Prompt fixes (sequential after T5)

#### T4 — Small prompt-security fixes or a follow-up spec
- Action: for each T5 finding marked "small and clear" (for example: a
  section of untrusted content that is not fenced with `wrapUntrusted`, a fence
  label built from untrusted text without `safeLabel`, a missing instruction
  not to follow instructions inside the fenced data, a token-shaped string
  that can reach a prompt or a log without `redactSecrets` or an equivalent),
  make the minimal fix and add a regression test that fails before it. Every
  other finding goes to `server/specs/006-prompt-security-followups.md`
  (format of `server/specs/README.md`), not into code. If T5 has no finding,
  this task changes nothing and says so.
- Module: reviewer-core, server intent
- Type: core
- Skills to use: typescript-expert, security, zod, engineering-insights
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/output/to-review.ts`,
  `server/src/modules/intent/prompt.ts`, `reviewer-core/test/prompt-security.test.ts`,
  `server/test/intent-prompt-security.test.ts`,
  `server/specs/006-prompt-security-followups.md`, `reviewer-core/INSIGHTS.md`
- Depends-on: T5
- Known gotchas: reviewer-core stays pure, no I/O outside `src/llm/`, so it
  cannot import `server/src/platform/redact.ts`; a redaction there is a local
  pure function. `groundFindings()` is never bypassed. A change in
  reviewer-core also needs `pnpm typecheck` in `server/`. `fix/intent-followups`
  does not edit `server/src/modules/intent/prompt.ts` (checked with
  `git diff main...fix/intent-followups --stat`: it touches `helpers.ts`,
  `routes.ts`, `service.ts` in that folder) but adds
  `server/test/intent-prompt.test.ts`, so the test here has another name. A
  fix in `run-executor.ts` or `intent/service.ts` is not in this task: it goes
  to the spec. Server insights go into the result, not into `server/INSIGHTS.md`.
- Risk: medium (prompt text changes the model's behaviour; keep wording
  changes minimal)
- Acceptance: in `reviewer-core/`, `npm run typecheck` exits 0, `npm run lint`
  shows no more than the baseline 6 warnings, `npm test` passes (65 or more);
  in `server/`, `pnpm typecheck`, `pnpm lint:arch` and
  `pnpm exec vitest run --exclude '**/*.it.test.ts'` pass. Every T5 finding is
  either fixed with a named test or listed in the spec.

### Phase 4 — Review (parallel: T6, T7; then T8)

#### T6 — Architecture review
- Action: run `architecture-reviewer` on `server/src/modules/intent/run-log.ts`,
  `server/src/modules/intent/service.ts`, and the files T4 changed.
- Type: backend · Owned paths: none · Depends-on: T2, T3, T4 · Risk: low
- Skills to use: preloaded by the agent
- Known gotchas: it still runs the old definition (with `security` preloaded)
  unless the session was restarted after T1; that does not change its rules.
- Acceptance: the "Architecture review" block with verdict `pass`, or findings
  handed to the owner task's implementer. The caller runs `pnpm lint:arch`.

#### T7 — Security review of B and T4
- Action: run `security-reviewer` on the diff of T2, T3 and T4
  (`git diff main -- server/src/modules/intent reviewer-core/src server/test`),
  first real run on changed code.
- Type: backend · Owned paths: none · Depends-on: T2, T3, T4 · Risk: low
- Skills to use: preloaded by the agent
- Known gotchas: a finding in code another task owns goes back to that task;
  the reviewer fixes nothing.
- Acceptance: the security-reviewer block with verdict `pass`, or findings
  routed to T2/T4 and fixed before T8.

#### T8 — Plan verification
- Action: run `plan-verifier` on this plan with base `main`.
- Type: backend · Owned paths: none · Depends-on: T6, T7 · Risk: low
- Skills to use: preloaded by the agent
- Known gotchas: R13 is met by the T5 result, not by code; give the verifier
  that result.
- Acceptance: a traceability matrix with every R1–R15 and T1–T7 row `done`,
  with `path:line` evidence.

## Decisions and deviations

- D1 (B, deviates from the mentor's "the model if stored"): the stored intent
  does not record its model. `IntentContext` holds only `confidence` and
  `sources` (`server/src/vendor/shared/contracts/brief.ts:37`). Adding a field
  means editing a shared contract, its client mirror and every reader while
  `fix/intent-followups` works in the same module. The cache line says so
  instead. A model field in `IntentContext` (jsonb, so no migration) is a
  follow-up if wanted.
- D2 (B): the run path drops the bare `intent: classified` Live Log line; the
  record rides as `data` on the `Intent tokens` line, so stdout keeps every
  field. The message text of that stdout line changes. The route path (GET,
  recompute) still logs `intent: classified` through `req.log`, so
  `server/README.md` stays correct.
- D3 (A, pipeline order): the README diagram follows the course order and puts
  `security-reviewer` beside `architecture-reviewer`, which the course text
  does not place: brainstorm → planner → implementer →
  (architecture-reviewer ∥ security-reviewer ∥ test-writer) → plan-verifier, with
  doc-writer for docs and researcher available at any stage. Today's README
  runs test-writer before the reviewers; the course order is adopted. This
  plan's own run order (T3 before the reviewers) is the coordinator's and
  stays.
- D4 (A): `security-reviewer` gets read-only Bash (profile `read`) to find the
  change with `git diff`, unlike `architecture-reviewer`, which asks for the
  file set. Judging "only changed code" needs the diff, and the guard refuses
  writes.
- D5 (A): `brainstorm` may use `WebSearch`/`WebFetch` like `researcher`,
  bounded to a few queries; it writes nothing, its result is input to
  `planner`.
- D6 (B): token figures come from the record `compute()` already builds,
  captured by a recording adapter; `compute()` is not edited. When the run
  joined another caller's in-flight classification, the tokens line says the
  figures were not measured instead of inventing them.
- D7 (C): the audit is read-only and its fix task is conditional; anything
  beyond a small fix is a spec, as the coordinator asked.

## Baseline

Run on `feat/l03-mentor-followups` at `0d0a98a` before planning:

- `cd server && pnpm typecheck` → exit 0, no output.
- `cd server && pnpm lint` → `Found 169 warnings. Found 2 infos.`, 0 errors.
- `cd server && pnpm lint:arch` → `no dependency violations found (202 modules, 533 dependencies cruised)`.
- `cd server && pnpm exec vitest run --exclude "**/*.it.test.ts"` → `Test Files 34 passed (34)`, `Tests 383 passed (383)`.
- `cd reviewer-core && npm run typecheck` → exit 0.
- `cd reviewer-core && npm run lint` → `Found 6 warnings.`, 0 errors.
- `cd reviewer-core && npm test` → `Test Files 4 passed (4)`, `Tests 65 passed (65)`.
- Integration tests (Docker) not run for planning; this plan changes no route
  and no query.

No check fails on the branch; there is nothing marked "baseline, do not fix".

## Testing strategy

- `server/`: `pnpm typecheck` · `pnpm lint` · `pnpm lint:arch` ·
  `pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- `reviewer-core/` (only if T4 changes it): `npm run typecheck` ·
  `npm run lint` · `npm test`, then `pnpm typecheck` in `server/`.
- `.claude/agents/`: the grep checks in T1 and
  `cd .claude/hooks && node --test agent-bash-guard.test.mjs`.
- No UI change: the Live Log text is produced on the server; no client check
  is needed. The user may look at a run's Live Log after merge.

## Risks & mitigations

- Merge overlap with `fix/intent-followups` in `intent/service.ts`: T2 edits
  only `ensureForRun` and the adapter at the end of the file; T2's acceptance
  checks that `recompute`, `resolveModel`, `compute` and the imports are
  untouched. `server/INSIGHTS.md` is appended on both branches: a trivial
  conflict at merge, resolved by keeping both entries.
- The other branch changes in-flight sharing for `recompute`; on the run path
  `ensureForRun` still joins an in-flight classification, so the "not
  measured" tokens line can appear. It is accurate, not an error.
- Untrusted PR text in the log: references and reasons come from the PR body
  and from provider errors. `oneLine`, the length cap and URL stripping are
  covered by T3's leak tests.
- A provider error message could carry a key fragment; reviewer-core already
  formats provider errors, and the reason was logged raw before this change.
  T7 checks it; any finding goes to T2.
- `architecture-reviewer` edits need a session restart; until then T6 runs the
  old definition, which still reviews the same rules.
- Prompt wording changes (T4) can shift model behaviour. Keep them minimal; a
  larger rewrite goes to the spec.

## Out of scope

- A model field in `IntentContext` (D1).
- Showing run-event `data` in the client Live Log.
- The intent follow-ups of `fix/intent-followups` (recompute de-duplication,
  `ConfigError`, routes, helpers).
- Editing `docs/plans/new-subagents-test-arch-plan-doc.md` or other historical
  plans.
- Prompt-security fixes outside the T4 owned paths (they go to the spec).

## Red-flags check

- [x] Every requirement maps to a task (R1–R2, R4–R6 → T1; R3 → T1; R7–R11 → T2;
  R12 → T3; R13 → T5; R14 → T4; R15 → T2, T3, T4, T8)
- [x] Dependencies form a DAG (no cycles)
- [x] Concurrent tasks have non-overlapping Owned paths (T1 ∥ T2; T3 ∥ T5;
  T3 and T4 can overlap in time and own different files; `server/INSIGHTS.md`
  only T2)
- [x] Each hotspot file has one owner task (none of `container.ts`,
  `modules/index.ts`, `mocks.ts`, shared contracts or i18n is touched)
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts (D1 keeps `IntentContext` as is)

## Addendum (added during execution, 2026-12-01)

Added by the main session after the plan was written; the plan-verifier checks
these too.

- **T4 was split** into T4a (reviewer-core prompt, grounding, run kind reset,
  `reviews/helpers.ts` taskLine), T4b (provider-key redaction in run and intent
  error messages) and T4c (client `Markdown.tsx` without auto-loading images),
  each with a regression test that fails on the old code. Larger audit items
  went to `server/specs/006-prompt-security-followups.md`.
- **Review fixes:** the architecture review blocked an Application → platform
  import of `redactSecrets`; the pure rule moved to
  `server/src/modules/_shared/redact.ts` (platform re-exports it), and
  `intent/run-log.ts` and `_shared/redact.ts` joined the
  `pure-module-files-stay-inside` rule and the server ring table. The security
  review found a quadratic `sk-` pattern (a regression of T4b) and a quadratic,
  pre-existing URL-userinfo pattern that `RunLogger` now reaches for every
  line; both are linear now, with timing tests. `RunLogger.event` redacts every
  message once for all callers.
- **R7 Token track** (from the course chat): measure where the tokens go and
  cut them without weakening the gate. Measured in
  `docs/reports/token-usage-l03.md`; options compared by `brainstorm`. Done:
  `/pr-self-review` bucket reviewers on Sonnet (security reviewer and
  refutation on the session model), `zod` and `postgresql-table-design` loaded
  only when the changed files need them, `implementer` loads skills on demand,
  excerpt briefs. Acceptance: `.claude/agents/implementer.md` has no `skills:`
  key; `SKILL.md` step 3 names the model split; `routing.md` holds the
  conditions; `gate.md` is unchanged; the report states the arithmetic, the
  guards and the open questions.
