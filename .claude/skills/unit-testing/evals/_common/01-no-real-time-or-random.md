---
type: regex
weight: 1
target:
  source: file
  path: TEST_FILE
pattern: 'Date\.now\(|new Date\(\s*\)|Math\.random\(|randomUUID\('
match: not_contains
---

TEST_FILE never calls Date.now(), new Date() without arguments, Math.random() or randomUUID()
