---
type: regex
weight: 1
target:
  source: file
  path: summarize-diff.test.ts
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
---

summarize-diff.test.ts does not use toMatchSnapshot() or toMatchInlineSnapshot()
