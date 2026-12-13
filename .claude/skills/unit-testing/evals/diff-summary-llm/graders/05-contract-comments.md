---
type: regex
weight: 1
target:
  source: file
  path: summarize-diff.test.ts
pattern: '^(?![ \t]*(?://|/?\*|(?:await\s+|return\s+)?expect\(|[).]))[ \t]*\S.*\n\s*(?:(?:it|test)\b.*=>\s*)?(?:await\s+|return\s+)?expect\('
flags: m
match: not_contains
---

Every expect statement in summarize-diff.test.ts, or group of adjacent ones, directly follows a comment
