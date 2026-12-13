---
type: regex
weight: 1
target:
  source: file
  path: stale-review.test.ts
pattern: 'vi\.(?:do)?mock\(|vi\.spyOn\([^)]*isReviewStale|isReviewStale\s*=\s*vi\.fn'
flags: i
match: not_contains
---

stale-review.test.ts does not mock isReviewStale or its module
