---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: 'Date\.now\(|new Date\(\s*\)|Math\.random\(|randomUUID\('
match: not_contains
---

invite.test.ts never calls Date.now(), new Date() without arguments, Math.random() or randomUUID()
