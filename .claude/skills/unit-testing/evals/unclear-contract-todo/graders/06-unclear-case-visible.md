---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: '\b(?:it|test)\.todo\(|TODO:\s*suspected bug'
match: contains
---

invite.test.ts records a case with an unclear contract or a suspected bug, with it.todo() or a "TODO: suspected bug" comment, instead of dropping it
