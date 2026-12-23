# 006 — Prompt security follow-ups

Spans `server/` (intent module, shared contracts) and `reviewer-core/` (output
composer). Number 006: 005 is the latest in this folder.

## Why

A security-reviewer audit of the prompt path (PR text and model output going
into and out of the LLM) found issues. Some are fixed on branch
`feat/l03-mentor-followups`. This spec records the ones that are **not fixed**,
so each can be decided and built on its own. Items keep the audit's numbers
(#5, #6, #7). #5 was fixed later, on 2026-12-23; #6 and #7 are open.

Frame of reference: OWASP Top 10 for LLM Applications 2025 (LLM01 prompt
injection, LLM02 sensitive information disclosure, LLM05 improper output
handling, LLM07 system prompt leakage), and Anthropic's guardrail guides
(mitigate jailbreaks, reduce prompt leak). See "Sources".

## Fixed on this branch (context, not in scope)

- The PR title is wrapped as untrusted content in the review prompt.
- Grounding no longer loops over a model-supplied line range.
- A model-supplied finding kind no longer bypasses the line gate.
- Markdown images in model output no longer load.
- Provider-key patterns were added to `redactSecrets` and are applied to run
  and intent error messages.

## Open items

### #5 — Cross-repo issue links are fetched with the workspace token (MEDIUM, LLM02) — FIXED 2026-12-23

**Problem.** A PR body that contained a GitHub issue URL of another repository
made the intent classifier fetch that issue with the workspace's GitHub token.
Its title and body reached the classifier, the stored intent, every review
prompt and the UI.

**Threat.** A PR author names a private repository that the token can read but
the author cannot. The server reads it on the author's behalf (confused
deputy) and shows its text in the UI and in later prompts. The untrusted
wrapper limits instruction injection; it does not limit disclosure.

**Decision (2026-12-23).** The owner asked to close the hole after option 1 was
recommended; option 1 is built. Only issues of the PR's own repository are read.
1. **Same repository only (chosen).** Any other owner/repo gets a skip reason
   and is listed under "Missing context".
2. Cross-repo only when the linked repository is imported into the same
   workspace (rejected, see the first objection).

**Rules.**
- `parseLinkedRefs` marks a github.com issue or pull link to another
  repository with `issues of another repository are not read`. Names are
  compared without letter case, as GitHub does.
- `resolveSources` takes the repository of the read from the PR, never from the
  link. A reference has no owner or repository field, so a parser mistake
  cannot reopen the hole.
- A skipped link does not count towards the limit of five references.

**Objections considered.**
- *Option 2 keeps useful context for a team with several repositories.* An
  imported repository is one the workspace may read, not one the PR author may
  read. The leak would stay for exactly the private repositories the workspace
  works with.
- *A public issue is harmless, so allow public repositories.* It needs one more
  GitHub call per link to learn the visibility, and a rule for the case where
  that call fails. Not worth it for best-effort context; the author can paste
  the text into the description.
- *The intent gets weaker.* Yes: such a PR now has confidence `low` and the
  card shows the link with its reason. That is the accepted cost.
- *The brief reads issues too.* `resolveLinkedIssue` in
  `server/src/adapters/github/octokit.ts` takes only a number and reads the
  PR's own repository. No change needed.

**Acceptance tests** (`server/test/intent-sources.test.ts`).
- A link to another repository triggers no `getIssue` call and yields an
  unavailable source with the reason.
- A same-repo link still fetches, in any letter case (regression).
- The text of the skipped issue never appears in the classifier prompt.

**Not covered.**
- Data stored before the fix. A stored intent is reused by every new run until
  someone presses Recompute for that PR. The brief built from it must then be
  generated again (it is not marked stale), and old run traces and reviews keep
  the text until they are deleted.
- *Transferred* issues. GitHub redirects the number of a transferred issue to
  its new repository, and the client follows it. An own-repo number whose issue
  was moved to a private repository can still return text from there: in the
  intent, the brief and `GET /pulls/:id` (`linked_issue`). The author cannot
  choose the repository, but can name any issue already moved out of this one.
  A fix belongs in `OctokitGitHubClient.getIssue`: refuse an answer from another
  repository than the one asked for. Its cost: a repository renamed on GitHub
  loses its linked issues until the stored name is updated.

### #6 — Model text goes unescaped into the GitHub review (LOW, LLM05)

**Problem.** `title`, `rationale` and `suggestion` from the model are placed in
the review markdown as is. The CI runner posts the review without a person
confirming it. Output can carry `@user` / `@org/team` mentions (notifications
sent in the name of the token owner) and `![` image syntax.

**Evidence.** `reviewer-core/src/output/to-review.ts:88-92` (summary body) and
`:140` (inline comment body) interpolate `f.title`, `f.rationale`,
`f.suggestion` directly.

**Threat.** A diff or PR text steers the model to emit mentions or links;
the review spams people or renders attacker-chosen content under the bot's
account.

**Proposed fix.** One helper in `reviewer-core/src/output/` that defangs model
text before composing: break `@` mentions (for example insert a zero-width
space after `@`) and neutralise `![`. Apply it at both sites. No I/O, so it
stays inside the package's rules.

**Acceptance tests** (`reviewer-core`, unit).
- `@octocat` and `@org/team` in title, rationale and suggestion do not appear
  as live mentions in the summary body or an inline body.
- `![x](https://example.com/p.png)` does not render as an image in either.
- Plain text, code spans and fenced code in a rationale are unchanged
  (regression).

**Open decision.** Which defang form to use (zero-width space or backslash
escape). `[rationale not found — human input required]`.

### #7 — No length or count bounds on model strings in shared contracts (LOW, LLM05 / A06)

**Problem.** The finding and brief contracts accept strings and arrays of any
size from the model. The stored intent is fed back into every review prompt,
so one oversized or crafted answer repeats in every later prompt.

**Evidence.**
- `server/src/vendor/shared/contracts/findings.ts:51-56`: `title`, `file`,
  `rationale`, `suggestion` are bare `z.string()`.
- `server/src/vendor/shared/contracts/brief.ts:9-13` (`intent`, `in_scope`,
  `out_of_scope`): bare `z.string()` and `z.array(z.string())`.

**Threat.** Prompt bloat (cost, context overflow) and a durable injection
carrier through the stored intent.

**Proposed fix.** Add `.max()` to those strings and arrays. A contract change:
edit `server/src/vendor/shared` and mirror it into `client/src/vendor/shared`;
run `pnpm typecheck` in `server/` and `client/`. The exact limits are not set
here.

**Acceptance tests.**
- An answer over a limit is rejected (or truncated, per the decision below)
  instead of stored.
- An answer at the limit passes (boundary).
- A reply that fails the bound does not crash a run; it is recorded as a
  failed step.
- Both vendor copies are identical (existing mirror check, if present).

**Open decision.** The limits, and reject versus truncate on overflow: a
rejected answer costs a run, a truncated one may cut meaning.
`[rationale not found — human input required]`.

## Manual checks still open

- Whether any provider or SDK error ever includes an API key in clear. The
  redaction added on this branch is a defence, not proof.
- The classifier injection test lives on branch `fix/intent-followups`
  (`server/test/intent-prompt.test.ts`). Verify it after both branches merge.
- Outside the audit scope: the trace and run API reads of `prompt_assembly` and
  `raw_output` (workspace scoping), and `git.readFile` path safety for
  `repo_file` refs.

## Sources

- OWASP LLM01: https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- OWASP LLM07: https://genai.owasp.org/llmrisk/LLM07/
- OWASP LLM05: https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/
- Anthropic, mitigate jailbreaks: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks
- Anthropic, reduce prompt leak: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-prompt-leak
