import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const STALE_REVIEW_PROMPT = `Write unit tests for the isReviewStale function.

stale-review.ts:

\`\`\`ts
${fx("stale-review.ts")}\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "tests a clock-dependent function under a fixed clock and states each contract",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "turns on fake timers with `vi.useFakeTimers()` and sets a fixed date with `vi.setSystemTime(...)`",
      "calls `vi.useRealTimers()` inside an `afterEach` hook",
      "tests the real `isReviewStale` imported from its module: no `vi.mock`, `vi.fn` or `vi.spyOn` replaces it",
      "EVERY `expect` statement has a comment with the expected behaviour on the line DIRECTLY above it; a comment at the start of the test with setup code between it and the `expect` fails this practice, and so does a single `expect` without its comment",
    ],
    threshold: 1.0,
  },
];
