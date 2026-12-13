---
type: regex
weight: 1
target:
  source: file
  path: summarize-diff.test.ts
pattern: 'implements\s+LLMProvider\b|(?:\bas|\bsatisfies|:)\s*LLMProvider\b|new\s+MockLLMProvider\('
match: contains
---

summarize-diff.test.ts uses a fake object typed as LLMProvider
