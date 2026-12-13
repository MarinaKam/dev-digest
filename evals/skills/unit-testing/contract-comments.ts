/**
 * The check for "a comment directly above every `expect`". The same pattern is in the Skill Creator
 * graders (`.claude/skills/unit-testing/evals/<case>/graders/*contract-comments.md`); a test keeps them equal.
 */

import type { Forbidden } from "../../src/scoring/code-check.js";

export const CONTRACT_COMMENTS_PATTERN =
  /^(?![ \t]*(?:\/\/|\/?\*|(?:await\s+|return\s+)?expect\(|[).]))[ \t]*\S.*\n\s*(?:(?:it|test)\b.*=>\s*)?(?:await\s+|return\s+)?expect\(/m;

export const CONTRACT_COMMENTS: Forbidden = {
  practice:
    "every `expect`, or group of adjacent ones, has a comment directly above it, with no other line between them",
  pattern: CONTRACT_COMMENTS_PATTERN,
};
