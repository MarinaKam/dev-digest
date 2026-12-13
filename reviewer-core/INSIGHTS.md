# reviewer-core — insights

Things learned while working in `reviewer-core/` that the code does not show.

Append-only: add a new entry at the bottom of its section, never rewrite or
delete an old one. If an entry turns out to be wrong, add a new entry that says so.

Entry format, one line per entry:

```
- **YYYY-MM-DD** — <concrete, actionable insight>. Evidence: `path/file.ts:NN`.
```

Write an entry only if a reader can act on it without re-investigating, and
only if it is not obvious from reading the code.

## What Works
<!-- Approaches and solutions that proved effective here. -->
- **2026-11-29** — To test a provider's transport, run a `node:http` server on `127.0.0.1:0` and point `baseURL` at it. A fake `fetch` would skip node-fetch, and node-fetch is where the hang and the "Invalid response body" error live. `writeHead` + `flushHeaders` with no body reproduces the OpenRouter stall, and `req.socket.destroy()` after a partial write reproduces the reset. Close with `closeAllConnections()` first, or `close()` waits for the stalled sockets. Evidence: `reviewer-core/test/openrouter-transport.test.ts:58`.
- **2026-11-29** — A race between two reads of `signal.aborted` can be tested without timing: take a real `new AbortController().signal` and `Object.defineProperty` an own `aborted` getter on it that turns true after a chosen read. `AbortSignal.any([fake, limit])` still accepts it, and the code under test reads the getter. This forces the second read in `classify()` to see the budget aborted. With a real `AbortSignal` that cannot happen (`aborted` changes only in a timer or event task, never between two synchronous reads), so the re-check there is defensive, not a reproduced race. Evidence: `reviewer-core/test/openrouter-transport.test.ts:340`, `reviewer-core/src/llm/attempts.ts:126`.

## What Doesn't Work
<!-- Failed approaches, dead ends and antipatterns, each with the reason it failed. -->

## Codebase Patterns
<!-- Conventions and architecture decisions specific to this module. -->
- **2026-11-27** — Skills are rules, not data, so they are not wrapped with `wrapUntrusted`: each is its own `<skill name version>` block, every `<skill`/`</skill` in its text is neutralised case- and space-insensitively, and a trusted `SKILL_RULE` is appended to the system message only when a skill is present. An agent with no skill gets a byte-identical prompt. Evidence: `reviewer-core/src/prompt.ts:58`.

- **2026-11-29** — The intent follows the `SKILL_RULE` pattern with one difference: the `## Intent` text is wrapped with `wrapUntrusted` (it derives from the PR body), while `SCOPE_RULE` is trusted and appended to the system message only when `intent.intent` is not blank. A blank summary with non-empty scope lists therefore gives no section and no rule, and `assembly.intent` is `null`. Evidence: `reviewer-core/src/prompt.ts:175`.

- **2026-11-30** — `assemblePrompt` neutralises only `<skill` tags in `parts.task`, not `<untrusted`: the server's `taskLine` embeds `wrapUntrusted('pr-title', …)` blocks in the task, and neutralising `<untrusted` there would break its own wrapper. Any author text in the task must be wrapped by the caller. `reviewPullRequest` also resets every model-supplied `kind` to `'finding'` before `groundFindings`, so a model cannot claim a full-file kind to skip the line gate. Evidence: `reviewer-core/src/prompt.ts:240`, `reviewer-core/src/review/run.ts:294`.

- **2026-12-06** — Project-context documents follow the intent pattern, not the skill one: each is `wrapUntrusted('spec:<path>', text)` (data), and the trusted `PROJECT_CONTEXT_RULE` joins the system message only when `specs` is non-empty, between `SKILL_RULE` and `SCOPE_RULE`. `renderProjectContext` is exported so the server counts tokens on the exact text; it also replaces `"`, `<`, `>` and control characters in the path label so a hostile path cannot leave `source="…"`. Evidence: `reviewer-core/src/prompt.ts:65`, `reviewer-core/src/prompt.ts:118`.

## Tool & Library Notes
<!-- Quirks and gotchas of dependencies and tooling. -->
- **2026-11-27** — A model chooses the language of its findings itself unless the prompt fixes it: `openrouter/deepseek/deepseek-v4-flash` returned a whole review of an English diff in Chinese (PR #8 in the fork, 3 findings), after earlier runs of the same agent on the same PR came back in English. The agent's own system prompt is not the place for the rule, because every agent needs it; it is the trusted `OUTPUT_LANGUAGE` block that `assemblePrompt` appends after the injection guard. Evidence: `reviewer-core/src/prompt.ts:32`.
- **2026-11-27** — `test/run.test.ts` imports the server's mock adapters (`../../server/src/adapters/mocks.js`), so every import those files make is resolved by this package's Vitest. When a server adapter imports `@devdigest/reviewer-core` by name, the suite fails with "Failed to load url @devdigest/reviewer-core" until `vitest.config.ts` aliases that name to `src/index.ts`. `npm run typecheck` does not show it: the tsconfig includes only `src/`. Evidence: `reviewer-core/vitest.config.ts:12`.
- **2026-11-29** — The `timeout` option of openai 4.104 covers only the wait for response headers: `fetchWithTimeout` clears its timer once `fetch` resolves, and the body is read with no limit. OpenRouter sends headers early, so a stalled generation hung a run for 25+ min. A per-request `signal` does reach the body: the SDK bridges it to its own AbortController, which node-fetch 2.7 keeps watching while the body streams. The SDK also retries a header timeout inside that signal's window unless `maxRetries: 0`. In Node the SDK uses node-fetch, not undici: a dropped body reads as `FetchError: Invalid response body while trying to fetch …: Premature close` (or `read ETIMEDOUT`). Evidence: `reviewer-core/node_modules/openai/core.js:382`, `reviewer-core/src/llm/attempts.ts:1`.
- **2026-12-06** — `OpenRouterProvider.completeStructured` never reads `req.timeoutMs`: each attempt is limited by its own `attemptTimeoutMs` (default `DEFAULT_ATTEMPT_TIMEOUT_MS` = 180 s). A caller that needs a shorter limit passes `req.signal` (it becomes the total budget). `req.transportRetries` (integer >= 0, checked) overrides the constructor's attempt count for that call as `transportRetries + 1`; it is not `maxRetries`, which re-prompts after invalid output. Evidence: `reviewer-core/src/llm/openrouter.ts:106`, `reviewer-core/src/llm/attempts.ts:24`.
- **2026-12-06** — `deepseek/deepseek-v4-flash` on OpenRouter reasons by default (`default_effort: high`; `none` is allowed); reasoning tokens are billed as output and sit inside `completion_tokens`. `StructuredRequest.reasoning = { effort }` is sent only when the provider id is `openrouter`; `reasoning_tokens` is read from `usage.completion_tokens_details` (`reasoningTokens`, null when never reported) and summed over chunks in `reviewPullRequest`. Onboarding, intent and conventions send `effort: 'none'`; reviews deliberately do not, until the `reasoning=` figure in the run's usage line shows what it costs. Evidence: `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/test/openrouter-transport.test.ts`.
- **2026-12-12** — A total time limit on a review call cuts answers that are still being written: `deepseek/deepseek-v4-flash` needed 175-178 s for some large pull requests, and a run on PR #39 lost three attempts in a row at exactly 180 s. Review calls therefore stream, and an attempt ends on silence (180 s to the first text, then 60 s without new text). Reasoning text counts as progress only if the upstream sends it; one that thinks in silence for more than 180 s is still cut, and the run log then says "no first text", not "silent". openai 4.104 ends the iteration of an aborted stream without an error, so a reader must check why the stream ended. Evidence: `reviewer-core/src/llm/stream.ts`, `reviewer-core/node_modules/openai/streaming.js:68`.
- **2026-12-12** — A model's `default_effort` on OpenRouter is not applied by every host. `deepseek/deepseek-v4-flash` on DeepInfra returns 0 reasoning tokens when the request has no `reasoning` field, and reasons when `effort: 'high'` is sent (4 pinned requests with the same small diff: 0, 0, 794 and 829 reasoning tokens; 3, 3, 5 and 4 findings). 22 of 23 reviews of PRs #34-#40 with `reasoning=0` cost exactly DeepInfra's price, and they are the 2-second, nearly empty ones. The provider therefore sends the model's default effort itself (`DEFAULT_EFFORT`); add an entry when a review agent moves to another reasoning model. DeepInfra streams the reasoning text (first text after about 0.5 s), so the silence limit sees it as progress. Evidence: `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/test/openrouter-transport.test.ts`.

## Recurring Errors & Fixes
<!-- Errors seen more than once, with the fix. -->
- **2026-11-27** — A change to `assemblePrompt`'s input shape is also consumed by the server's own prompt tests (`server/test/prompt-structured.test.ts`, `prompt-callers.test.ts`), which `npm test` here does not run and the server's `tsconfig` does not type-check. Run the server unit lane after any change to `PromptParts`. Evidence: `server/test/prompt-structured.test.ts:17`.

## Session Notes
<!-- What a session accomplished or decided, one line per point, under a `### YYYY-MM-DD` subheading. -->

## Open Questions
<!-- What was left unresolved or needs more investigation. -->
