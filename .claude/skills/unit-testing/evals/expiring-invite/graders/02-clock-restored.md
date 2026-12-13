---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: 'after(?:Each|All)\((?:(?!\}\s*\))[\s\S])*?useRealTimers'
match: contains
---

invite.test.ts restores the real clock in an afterEach or afterAll hook
