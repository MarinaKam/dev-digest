---
type: regex
weight: 1
target:
  source: file
  path: stale-review.test.ts
pattern: 'afterEach\([\s\S]{0,300}?useRealTimers'
match: contains
---

stale-review.test.ts calls vi.useRealTimers() in an afterEach hook
