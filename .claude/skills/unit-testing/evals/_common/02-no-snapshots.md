---
type: regex
weight: 1
target:
  source: file
  path: TEST_FILE
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
---

TEST_FILE does not use toMatchSnapshot() or toMatchInlineSnapshot()
