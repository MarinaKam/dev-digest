---
type: regex
weight: 1
target:
  source: file
  path: invite.test.ts
pattern: 'TODO: contract unclear[^\n]*\n(?:[ \t]*//[^\n]*\n)*\s*(?:await\s+|return\s+)?expect\('
match: not_contains
---

In invite.test.ts no expect statement follows a "TODO: contract unclear" comment
