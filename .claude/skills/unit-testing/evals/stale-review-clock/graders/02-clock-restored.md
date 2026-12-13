---
type: regex
weight: 1
target:
  source: file
  path: stale-review.test.ts
pattern: 'afterEach\((?:(?!\}\s*\))[\s\S])*?useRealTimers'
match: contains
---

stale-review.test.ts calls vi.useRealTimers() in an afterEach hook
