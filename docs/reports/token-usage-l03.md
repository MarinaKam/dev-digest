# Token usage of the agent pipeline and /pr-self-review (L03)
<!-- generated from: subagent_tokens of the session completion notices and a cl100k count of the files (js-tiktoken), .claude/skills/pr-self-review/SKILL.md, .claude/skills/pr-self-review/routing.md, brainstorm result from the caller's brief -->

A course mentor and peers asked how many tokens the agent pipeline and the `/pr-self-review` skill spend, on what, and how to cut it. This report gives the numbers measured in the L03 homework and follow-up session, explains where they come from, compares the ways to cut them, and says what was chosen and how to check that it worked. It is an explanation with reference tables. Numbers are copied from the session's token data; anything derived is marked "computed".

## Summary

- Measure used: `subagent_tokens`, the total shown in each subagent's completion notice. Files are sized with a cl100k tokenizer (js-tiktoken).
- Smart Diff homework subagents: about 3.25M tokens. Follow-ups so far: about 1.27M.
- One full `/pr-self-review` pass: 632,523 tokens (4 reviewers + 1 re-review). The 4 bucket reviewers hold 525,674 of them (computed: 83%); the security reviewer holds 106,849.
- An implementer costs 97k to 159k per task. The floor is the start-up context, not the work: 4 tool calls cost 99,509 and 1 tool call costs 110,025.
- Chosen now (all `.md` changes, one `git revert` undoes them): bucket reviewers on Sonnet, `zod` and `postgresql-table-design` only when the diff needs them, implementer skills loaded on demand, excerpt briefs instead of the whole plan.
- Expected effect (estimates, not yet measured): about 42% lower cost per self-review pass (cost, not tokens, because the saving comes from a cheaper model), about 8k fewer tokens per pass, implementer start about 99k to about 70k, which is about 200-245k fewer tokens per homework of 8 implementers.
- The catalogue of blocking findings in `gate.md` is unchanged.

## How a subagent's tokens add up

A subagent starts with a fixed context before it does any work: its agent definition, the instruction files it reads, and the skills it preloads or loads. The work (tool calls, file reads, output) comes on top. In this session the start-up part dominates.

Evidence from the implementers of the Smart Diff homework:

| Implementer task | subagent_tokens | tool uses |
|---|---|---|
| T5 messages | 99,509 | 4 |
| T1 contract | 97,431 | 10 |
| T6 hook | 105,941 | 7 |
| T3 route | 108,072 | 7 |
| T2 classifier | 108,974 | 9 |
| review-warning fixes | 110,025 | 1 (plus an earlier stopped part) |
| T8 groups | 119,081 | 18 |
| T9 DiffTab | 135,557 | 34 |
| T7 diff-viewer markers | 158,901 | 39 |

The example: T5 made 4 tool calls and still used 99,509 tokens; the review-warning fix made 1 tool call and used 110,025. More tool calls raise the total (T7: 39 calls, 158,901), but a task with almost no work does not go below roughly 97-110k. For comparison, a web researcher with no preloaded skills used 46,173 tokens with 16 tool uses, and `claude-code-guide` used 96,139 with 5 tool uses.

What is known about the start-up context (SKILL.md only; other `.md` references in brackets are loaded only when opened):

| Skill | Tokens |
|---|---|
| postgresql-table-design | 3,933 |
| react-testing-library | 4,612 (+859) |
| typescript-expert | 3,579 (+1,967) |
| security | 3,293 (+10,118) |
| onion-architecture | 2,740 (+5,489) |
| demo-video | 2,260 |
| frontend-architecture | 2,195 (+10,529) |
| mermaid-diagram | 1,894 |
| pr-self-review | 1,864 (+6,623) |
| react-best-practices | 1,618 |
| engineering-insights | 1,426 |
| drizzle-orm-patterns | 1,367 (+13,247) |
| zod | 1,357 (+39,101) |
| next-best-practices | 1,011 (+19,251) |
| fastify-best-practices | 844 (+42,651) |

The implementer preloads 12 skills, about 28k tokens of SKILL.md alone; the planner preloads 13, about 30k. Agent definitions are 1.2k-2.6k each (implementer 2,013; security-reviewer 2,639; architecture-reviewer 2,543; planner 2,538; test-writer 2,359; plan-verifier 2,100; doc-writer 2,060; researcher 1,950; brainstorm 1,222). Root `AGENTS.md` is 1,990 tokens; the package files are 1,917 (server), 1,540 (client), 631 (reviewer-core), 529 (e2e).

The skills and agent definition together explain about 30k of the 99,509. The rest of the floor is not itemised by the data; see Open questions.

## Where one /pr-self-review pass goes

The skill starts one reviewer per non-empty bucket plus one security reviewer (`.claude/skills/pr-self-review/SKILL.md`, step 3). In this session they were general-purpose agents on the session model (Opus). Each loads 4-6 skills through the Skill tool and reads the whole diff of its bucket against the base (`routing.md`).

| Reviewer | subagent_tokens | tool uses | Share of pass (computed) |
|---|---|---|---|
| security | 106,849 | 5 | 16.9% |
| frontend part A | 140,796 | 10 | 22.3% |
| frontend part B | 148,599 | 13 | 23.5% |
| backend | 131,840 | 14 | 20.8% |
| backend re-review after fix | 104,439 | 7 | 16.5% |
| **Pass total** | **632,523** | | 100% |

Bucket reviewers (all rows except security): 525,674. Frontend was split into two parts because `routing.md` says one reviewer reads about forty files well and a larger bucket is split by top-level folder. The refutation step (step 4, a fresh reviewer tries to disprove each critical) was not measured separately in this data.

## Options compared

Saving arithmetic is from the measured numbers above. "Cost" and "tokens" are different: option 1 saves money per token, not tokens.

| # | Option | Saving | Risk | Decision |
|---|---|---|---|---|
| 1 | Bucket reviewers on Sonnet; security reviewer and refutation stay on the session model | 525,674 of 632,523 tokens run at half price: about 42% lower cost per pass (computed: 262,837 / 632,523 = 41.6%). Token count unchanged | A cheaper model may miss a critical | Chosen, with a shadow-pass guard |
| 2 | `zod` only when a changed file imports zod or is under `vendor/shared`; `postgresql-table-design` only when `server/src/db/**` changed | About 8k tokens per pass (1.3% of 632,523) | A skill skipped when it was needed | Chosen, with a finding-count guard |
| 3 | One reviewer for small changes | About 50-80k per small pass (estimate) | Weaker separation of buckets | Deferred |
| 4 | Review only the task's changes through a new `--base` | None needed | Weakens the gate; incremental mode and `--target head` already exist | Rejected |
| 5 | Split the implementer into backend and UI agents | About 16.7-18.1k per start | Two copies of the agent drift apart | Rejected in favour of 5b |
| 5b | Implementer loads skills on demand instead of 12 preloaded (about 28k) | About 13-18k per start | A skill not applied when it was needed | Chosen, with per-implementer guards |
| 6 | Main session does mechanical tasks | About 197k per homework | The main session's context grows by about 10-20k (estimate), and the work loses the independent self-check a fresh implementer gives | Deferred |
| 7 | Excerpt briefs instead of "read the whole plan" (plan about 14.5k, estimated as bytes/4) | About 12.5k per start | An excerpt that omits context raises `NEEDS_CONTEXT` | Chosen, with per-implementer guards |
| 8 | Leave as is | None | None | Not chosen |

Options 5b and 7 together: implementer start about 99k to about 70k (99 minus 13-18 minus 12.5 is 68.5-73.5k, computed). For the 8 Smart Diff implementers, which together used 933,466 tokens (computed from the table above), the stated saving of about 200-245k is 21-26% (computed).

## Facts against the course-chat advice

The advice was: use a cheaper model for review subagents; run the skill manually before a PR, not on every push; do not load every skill into every bucket; review only the task's changes.

- Our hook does not run the review on push. It only blocks `git push` and `gh pr create` until a verdict exists for that exact content. The review is started by hand with `/pr-self-review` (`disable-model-invocation: true`).
- Incremental mode already narrows reviewers: when a review is recorded for the branch, only the files changed since then are reviewed, and the findings of the other files are carried over (`SKILL.md`, step 1). The cheap checks still run in full every time (step 2).
- A reviewer loads every skill listed for its bucket (`routing.md`, "Skills per bucket"). `zod` and `typescript-expert` are listed for every reviewed bucket, so the advice about not loading every skill is correct for them. Option 2 acts on `zod` and `postgresql-table-design`; the report does not change `typescript-expert`.
- Cheaper model for reviewers: adopted (option 1). Review only the task's changes: rejected as a new `--base` (option 4).

## Review flow after the change

```mermaid
flowchart TD
    Scope["1. scope: gate.mjs script, no model"] --> Checks["2. cheap checks: session model"]
    Checks --> Fail{"Any check failed?"}
    Fail -->|yes| Record
    Fail -->|no| Buckets["3. bucket reviewers: Sonnet"]
    Fail -->|no| Sec["3. security reviewer: session model"]
    Buckets --> Refute["4. refute each critical: session model"]
    Sec --> Refute
    Refute --> Record["5. record verdict: gate.mjs script, no model"]
    Record --> Report["6. report: session model"]
```

The diagram shows the six steps of `/pr-self-review` with the model of each step after the change. A failed check skips the reviewers and goes straight to recording (`SKILL.md`, step 2); the bucket and security reviewers run in parallel, and only the bucket reviewers move to Sonnet. The step 6 model is the session that runs the skill, because the skill does not name a model for it.

## What changed in this branch

All changes are `.md` files; one `git revert` undoes them, and the catalogue of blocking findings in `gate.md` is not touched.

- `.claude/skills/pr-self-review/SKILL.md` (1.5.0): step 3 starts bucket reviewers with `model: "sonnet"`; the security reviewer and the step-4 refutation verifier keep the session model; step 6 notes name each reviewer's model (option 1).
- `.claude/skills/pr-self-review/routing.md`: `zod` only when a changed file of the bucket imports zod or sits under `vendor/shared/`; `postgresql-table-design` only when `server/src/db/` changed (option 2).
- `.claude/skills/pr-self-review/README.md`: changelog row 1.5.0 with this basis and the shadow-pass guard.
- `.claude/agents/implementer.md`: no preloaded skills; it loads the task's `Skills to use` plus `engineering-insights` and `security` through the Skill tool (option 5b). Its "What you receive" says the brief is an excerpt and the plan file is opened only for a section the brief names (option 7).
- `.claude/agents/README.md`: the implementer row, its skill routing, and a "Briefing an implementer" paragraph. The brief itself is written by whoever starts the implementer (the main session), so the paragraph is the template (option 7).

## Guards and how to re-measure

- Option 1, shadow pass: re-run one bucket on the session model and compare criticals and catalogue-owned warnings with the Sonnet run. If Sonnet misses one, revert option 1.
- Option 2: count findings by owner skill before and after. A drop in `zod` or `postgresql-table-design` findings on a diff that needed them means the condition is too strict.
- Options 5b and 7, on the next plan run: record per-implementer `subagent_tokens`, the skills each implementer applied, the number of `NEEDS_CONTEXT` replies, and the plan-verifier traceability matrix. Compare the start cost with the 99,509 baseline of T5.
- Measure the same way as here: the `subagent_tokens` of each completion notice, summed per pass.

## First run of the new gate (this branch, 2026-12-01)

The follow-up branch was reviewed with the changed `/pr-self-review` (13 frontend and 19 backend files). `zod` and `postgresql-table-design` were not loaded: no changed file imports zod or touches `server/src/db`.

| Reviewer | Model | subagent_tokens | Critical | Warning | Note |
|---|---|---|---|---|---|
| frontend bucket | Sonnet | 110,607 | 0 | 2 | 2 |
| backend bucket | Sonnet | 109,902 | 0 | 1 | 1 |
| security | session model | 75,114 | 0 | 0 | 4 |
| backend re-review of 4 files changed after fixes | Sonnet | 143,487 | 0 | 1 | 2 |
| backend shadow pass (guard, one-off) | session model | 131,877 | 0 | 2 | 3 |

- Tokens per reviewer barely change with the model (about 110k on Sonnet against 104-149k on the session model in the homework pass); the saving is the price per token, half on Sonnet.
- Shadow-pass guard, backend bucket: neither model raised a critical, so the criterion "Sonnet reports every critical the session model reports" holds. Both reported the `RunLogger` data warning. The error-class issue in `redactRejection` was reported by both, but Sonnet rated it a note and the session model a warning. The session model added three notes Sonnet did not have. Option 1 stays; the severity difference is recorded so the next shadow pass can check whether it repeats.
- The real findings of the pass were fixed in commit `34e8592` and the four changed files were reviewed again, as the incremental procedure requires.

## Open questions

- What `subagent_tokens` counts exactly: the final context size, or the sum over all turns. If it is a sum over turns, a context re-read on every turn is counted every time, and the "floor" partly reflects the number of turns, not only the start-up size. The data does not say.
- Whether general-purpose reviewers carry heavy MCP tool schemas in their start-up context. The skills and agent definition explain about 30k of the 99,509-token floor; the remainder is not itemised.
- The plan size (about 14.5k) is a bytes/4 estimate, not a tokenizer count.
- The API price list is per token. On a subscription the effect shows as usage limits, not money, so "42% lower cost" means a lower share of the limit only if the limits weight models by price. No source was found on how subscription limits weight Opus against Sonnet.
- The earlier Intent Layer lab (from memory, not re-measured): about 2.1M subagent tokens (research 262k, planner 178k, 10 implementers 1.157M, doc-writer 154k, reviewers 350k). Its pending ideas not chosen here: merge sequential same-module tasks into one warm agent, and full reviewer passes only on risky modules.
