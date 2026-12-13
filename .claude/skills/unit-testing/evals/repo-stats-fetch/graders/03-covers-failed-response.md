---
type: regex
weight: 1
target:
  source: file
  path: repo-stats.test.ts
pattern: '(?:ok:\s*false|\b[45]\d\d\b)[\s\S]{0,600}?(?:\.rejects\b|toThrow)'
match: contains
---

repo-stats.test.ts checks that a non-ok response makes fetchRepoStats reject
