---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: 'useFakeTimers\([\s\S]*setSystemTime\(|useFakeTimers\(\{[^}]*\bnow\b'
match: contains
---

invite.test.ts turns on fake timers and sets a fixed date
