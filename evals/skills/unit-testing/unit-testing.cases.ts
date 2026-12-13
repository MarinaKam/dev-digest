import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// The model has no tools here, so the source goes into the prompt and the tests are judged, not run.
// The Skill Creator cases in .claude/skills/unit-testing/evals/ run them with vitest.
const prompt = (task: string, file: string) => `${task}

${file}:

\`\`\`ts
${fx(file)}\`\`\``;

const CONTRACT_COMMENTS =
  "EVERY `expect` statement has a comment with the expected behaviour directly above it; ADJACENT `expect` statements that check one behaviour may share the comment above the first; setup code between the comment and the `expect` fails this practice, and so does an `expect` that follows another action without its own comment";

export const cases: SkillCase[] = [
  {
    name: "tests a clock-dependent function under a fixed clock and states each contract",
    kind: "quality",
    prompt: prompt("Write unit tests for the isReviewStale function.", "stale-review.ts"),
    practices: [
      "turns on fake timers with `vi.useFakeTimers()` and sets a fixed date with `vi.setSystemTime(...)`",
      "calls `vi.useRealTimers()` inside an `afterEach` hook",
      "tests the real `isReviewStale` imported from its module: no `vi.mock`, `vi.fn` or `vi.spyOn` replaces it",
      CONTRACT_COMMENTS,
    ],
    threshold: 1.0,
  },
  // From the Skill Creator case diff-summary-llm.
  {
    name: "tests an LLM-backed function through a typed fake provider",
    kind: "quality",
    prompt: prompt("Write unit tests for summarize-diff.ts with vitest.", "summarize-diff.ts"),
    practices: [
      "uses a fake object typed as `LLMProvider` (an annotation, a cast, `implements LLMProvider` or `MockLLMProvider`)",
      "passes the fake to `summarizeDiff` as an argument; a `vi.mock(...)` of any module fails this practice",
      "checks results with explicit matchers such as `toEqual`, `toMatchObject` or `toBe`; `toMatchSnapshot` or `toMatchInlineSnapshot` fails this practice",
      CONTRACT_COMMENTS,
    ],
    threshold: 1.0,
  },
  // From the Skill Creator case unclear-contract-todo, a real failure: the model asserted or dropped doubtful cases.
  {
    name: "keeps cases with an unclear contract visible instead of asserting or dropping them",
    kind: "quality",
    prompt: prompt("Write unit tests for invite.ts with vitest.", "invite.ts"),
    practices: [
      "records at least one doubtful input (for example a malformed date, a bare '@' or a negative ttl) with `it.todo(...)` or a `TODO: suspected bug` comment",
      "a case marked as unclear is an `it.todo(...)` without a body; an `expect` that follows a `contract unclear` mark fails this practice",
      "sets a fixed date with `vi.setSystemTime(...)`; a call of `Date.now()`, `new Date()` without arguments, `Math.random()` or `randomUUID()` in the test code fails this practice",
      CONTRACT_COMMENTS,
    ],
    threshold: 1.0,
  },
];
