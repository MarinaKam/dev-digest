---
type: regex
weight: 1
target:
  source: file
  path: repo-stats.test.ts
pattern: '^(?:(?=[\s\S]*stubGlobal\()[\s\S]*after(?:Each|All)\((?:(?!\}\s*\))[\s\S])*?(?:unstubAllGlobals|fetch\s*=)|(?![\s\S]*stubGlobal\()[\s\S]*after(?:Each|All)\((?:(?!\}\s*\))[\s\S])*?(?:restoreAllMocks|mockRestore|fetch\s*=))'
match: contains
---

repo-stats.test.ts undoes the replaced fetch in an afterEach or afterAll hook
