---
type: regex
weight: 1
target:
  source: file
  path: repo-stats.test.ts
pattern: 'vi\.(?:do)?mock\(|vi\.spyOn\(\s*\w*(?:median|stats)'
flags: i
match: not_contains
---

repo-stats.test.ts does not mock or spy on median.ts or repo-stats.ts
