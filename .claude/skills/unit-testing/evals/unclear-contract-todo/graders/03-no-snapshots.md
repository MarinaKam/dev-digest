---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
---

invite.test.ts does not use toMatchSnapshot() or toMatchInlineSnapshot()
