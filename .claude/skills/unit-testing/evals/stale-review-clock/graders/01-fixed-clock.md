---
type: regex
weight: 1
target:
  source: file
  path: stale-review.test.ts
pattern: 'useFakeTimers\([\s\S]*setSystemTime\('
match: contains
---

stale-review.test.ts calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTime()
