---
type: regex
weight: 1
target:
  source: file
  path: summarize-diff.test.ts
pattern: 'vi\.(?:do)?mock\('
flags: i
match: not_contains
---

summarize-diff.test.ts does not mock a module
