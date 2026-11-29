# 001 — Review engine contract

Milestone M1. `reviewer-core/` only. This spec was written after the code: it
records the contract the starter engine already has, so that a later change to
it starts from a written baseline.

## Why

The server, and later CI, call one function to review a pull request. What goes
in, what comes out and which rules always hold must not depend on reading
`run.ts`.

## Entry point

`reviewPullRequest(input: ReviewInput): Promise<ReviewOutcome>`, exported from
`src/index.ts`.

## Input

| Field | Required | Meaning |
|---|---|---|
| `systemPrompt` | yes | The agent's system prompt. Trusted. |
| `model` | yes | Model id for the injected provider. |
| `diff` | yes | The PR's parsed unified diff; hunks carry new-side line numbers. |
| `llm` | yes | The `LLMProvider` to call. The engine's only side effect. |
| `strategy` | no | `auto` (default), `single-pass` or `map-reduce`. |
| `prDescription` | no | PR body. Untrusted. |
| `repoMap` | no | Repo skeleton. Untrusted. |
| `callers` | no | Callers-of-changed-symbols digest. Untrusted. |
| `skills`, `memory`, `specs` | no | Prompt slots for later milestones. |
| `task` | no | Task framing line. |
| `maxRetries` | no | Structured-output retry budget (default 2). |
| `mapThresholdLines` | no | Line threshold for `auto` (default 400). |
| `budgetMs` | no | Wall-clock budget of each model call, its transport retries and JSON reprompts included (default 12 min). Every call gets a fresh budget, passed to the provider as `signal`; on expiry the review throws and is not retried. |
| `sessionId` | no | Forwarded to the provider to group the calls of one review. |
| `onEvent` | no | Progress sink. |
| `checkCancelled` | no | Called before each model call; throws to abort. |

## Output

| Field | Meaning |
|---|---|
| `review` | `{ verdict, summary, score, findings }` after grounding. |
| `grounding` | Summary such as `"3/4 passed"`. |
| `dropped` | Findings removed by grounding, each with a reason. |
| `mode` | Which path ran: `single-pass` or `map-reduce`. |
| `assembly` | The assembled prompt, for the run trace. |
| `chunks` | One label per model call. |
| `tokensIn`, `tokensOut` | Token usage over all calls. |
| `costUsd` | Cost of the run, or `null` when it is unknown. `0` is a real cost. |
| `raw` | The raw model output(s), joined. |

## Rules

1. **No I/O.** The engine does not touch a database, GitHub, the filesystem or
   the environment. Everything arrives in `ReviewInput`.
2. **Untrusted content is fenced.** The diff, PR description, repo map, callers
   and specs are wrapped with `wrapUntrusted` and the injection-guard rule is
   appended to the system prompt on every run.
3. **An optional slot that is empty is left out** of the prompt. With only the
   required fields the prompt is the diff-only prompt.
4. **Every finding cites the diff** or is dropped (see
   `docs/grounding-and-scoring.md`).
5. **The score is computed from the surviving findings**: 100 minus 35 per
   CRITICAL, 12 per WARNING, 3 per SUGGESTION, clamped to 0..100. The model's
   own score is never returned.
6. **Severity has exactly three levels**: `CRITICAL`, `WARNING`, `SUGGESTION`
   (the `Severity` contract in `@devdigest/shared`).
7. **`auto` makes one model call** unless the diff is over the threshold and has
   more than one file; then it makes one call per file.
8. **A cancelled run throws** whatever `checkCancelled` throws; the engine does
   not define the error type.
9. **`costUsd` is `null`, never `0`, when the price is unknown.**
10. **A model call that stalls is retried, not left hanging** (OpenRouter
    provider, `src/llm/attempts.ts`). The OpenAI SDK timeout covers only the
    wait for response headers, so each attempt gets its own fresh
    `AbortSignal.timeout` (180 s, body included), combined with the call's
    `budgetMs` signal. A timed-out attempt and network read errors
    (`ETIMEDOUT`, `ECONNRESET`, socket hang up, "Invalid response body",
    408/409/429/5xx) are retried with the same request, up to 3 attempts in
    all, with a short backoff. This is separate from the invalid-JSON repair
    retry. Other errors (for example 401) are not retried. Each attempt is
    reported through `onEvent` as `model attempt N/3: <outcome> after <s> s`.
    When the attempts run out, the review fails with every attempt and why it
    ended (`The model did not answer: 3 attempts: #1 stalled after 180 s, …`);
    when `budgetMs` runs out, it fails at once and is not retried. Invalid
    numeric options (`maxRetries` not an integer >= 0, `attemptTimeoutMs` not
    a finite number > 0, `retryBackoffMs` not a finite number >= 0) are
    rejected with a `RangeError` when the provider is built, not clamped.
11. **The time budget scales with the work.** `budgetMs` is per model call,
    not per review: single-pass makes one call, map-reduce one per file, and
    each starts with its own budget. A review is therefore bounded by
    `calls × budgetMs` (a 30-file map-reduce review at the default: 30 × 12
    min), and a large healthy review is never cut because its calls together
    take longer than one call may. The error names the call:
    `Time budget of 12 min for one model call used up (src/a.ts): …`.

## Out of scope

Deciding which agents run, persisting anything, posting to GitHub, building the
repo map or the callers digest. Those belong to the caller.

## Known limits

- Grounding checks where a finding points, not whether it is true.
- Without streaming, a healthy answer that takes longer than 180 s is cut and
  asked again; a stalled one is noticed only after 180 s. The OpenAI and
  Anthropic providers ignore the `signal`, so neither the attempt limit nor
  the per-call budget bounds their calls.
- There is no cap on the review as a whole: its upper bound grows with the
  number of files in map-reduce mode, by design (rule 11). An attempt cut off after the provider billed it
  reports no usage, so its cost is not counted.
- The verdict comes from the model (worst verdict wins across per-file calls);
  only the score is recomputed.
