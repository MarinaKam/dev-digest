# Demo: Multi-agent review of one pull request

Scenario for `demo-video`, branch `feat/multi-agent-review`.
Flow: `demo/feat-multi-agent-review/01-multi-agent-review.flow.json` (git-ignored).
The 30 numbered steps below match the flow one for one.

Setup: `http://localhost:3000`, API `http://localhost:3001`, 1440x900,
dark theme, English UI. Before the first frame, open
`/repos/bb5c3f25-93ce-4e09-8bfa-2e0a39db7168/pulls/5` and wait for
`feat(reviews): share a review to a webhook`.

## Video 1 — Multi-agent review: compare live progress and grouped findings

**Status:** ✅ recorded 2026-12-20 · [01-multi-agent-review.mp4](../../demo/feat-multi-agent-review/01-multi-agent-review.mp4) · 28 s

**Preconditions:**
- Package checks, `pr-self-review`, the UI walkthrough and user diff review must
  pass before recording. The orchestrator owns preflight, dry run and recording.
- The stack and recording tools are available. PR #5 in `MarinaKam/dev-digest`
  has an accessible diff and cached intent.
- All five agents start checked. Deselecting Security Reviewer and Test Quality
  Reviewer leaves Performance Reviewer, API Contract Reviewer and General Reviewer.
- Provider credentials and balance support one paid launch of three reviews.
  The existing scenario records approval for this launch; do not automatically
  retry a launch whose outcome is uncertain.
- Three lanes finish within 240000 ms. General Reviewer produces a finding with
  a suggested fix, and its trace is available. Comparison groups and conflicts
  depend on model output; an empty conflict result must be shown honestly.
- No other session starts a newer multi-run during filming if the closing page
  is to show this same run.

**Changes data:** Only step 7: one multi-run, three agent runs and model cost.
Steps 4, 5 and 16 explicitly use `changesData: false`: they change UI selection
or filtering and must execute during a dry run. The dry run skips the launch;
dependent steps may then be reported as not verified.

**Timing:** Default holds throughout, except the results caption at step 13
(`hold: 2400`). Step 12 is the sole off-camera wait (`timeout: 240000`).
It throws until `main` contains no leaf element whose trimmed text is exactly
`Running` and at least three whose text is exactly `Done`. Counting leaf elements
avoids counting the same status again through its parent wrappers.

**Steps:**

1. Caption: Multi-agent review: three perspectives on one pull request
2. Open the agent picker. `["find", "text", "Run agents", "click", "--exact"]`
3. Wait for the picker. `["wait", "--text", "Pick agents to run"]`
4. Deselect Security Reviewer. `["find", "role", "checkbox", "click", "--name", "Security Reviewer"]`
5. Deselect Test Quality Reviewer. `["find", "role", "checkbox", "click", "--name", "Test Quality Reviewer"]`
6. Caption: Keep Performance, API Contract and General Reviewer
7. Start three agent reviews. **(changes data)** `["find", "role", "button", "click", "--name", "Run multi-agent review (3)"]`
8. Wait for the results route. `["wait", "--url", "**/multi-agent-review/**"]`
9. Wait for the results heading. `["wait", "--text", "Multi-Agent Review"]`
10. Show Columns view. `["find", "role", "button", "click", "--name", "Columns", "--exact"]`
11. Caption: Follow progress across three reviewer lanes
12. Wait for three Done pills and no Running pills. *(off camera; timeout 240000 ms)*
13. Caption: All three reviews are done; compare findings by agent (hold 2400 ms)
14. Center Where agents disagree.
15. Caption: Compare agent verdicts at matching code locations
16. Show only conflicts. `["find", "role", "switch", "click", "--name", "Show only conflicts"]`
17. Caption: Focus the comparison on conflicting verdicts
18. Show Tabs view. `["find", "role", "button", "click", "--name", "Tabs", "--exact"]`
19. Select General Reviewer. `["find", "role", "tab", "click", "--name", "General Reviewer"]`
20. Wait for the first finding detail. `["wait", "--text", "SUGGESTED FIX"]`
21. Expand the suggested fix. `["find", "text", "SUGGESTED FIX", "click"]`
22. Center SUGGESTED FIX.
23. Caption: Inspect the suggested fix for the first finding
24. Open the General Reviewer trace. `["find", "role", "button", "click", "--name", "View trace", "--exact"]`
25. Wait for the trace drawer. `["wait", "[role=\"dialog\"]"]`
26. Caption: Inspect the trace behind an individual agent run
27. Close the trace drawer. `["press", "Escape"]`
28. Open the latest multi-agent review. `["open", "http://localhost:3000/multi-agent-review"]`
29. Wait for New review. `["wait", "--text", "New review"]`
30. Caption: Return to the latest run; New review is ready when needed

**Locator notes:** The orchestrator verified these locators in the running app.
`find` supports click, fill, check, hover and text; use checkbox clicks, not
`uncheck` or `:has-text` selectors. General Reviewer's tab name has a score
appended, so its name match deliberately omits `--exact`. The first finding's
detail is already shown. Tabs view has exactly one View trace button.
Columns and Tabs use exact button names. Lane headings are `h2` elements;
status pills read Running or Done. `flow.md` allows `press Escape`.
The only evals are the completion wait and centering the comparison `h2`
and SUGGESTED FIX `summary`. No assertion-only evals remain beyond that wait.

**Not filmed:** the completion wait, provider settings, secrets, raw-output copying,
accepting/dismissing findings, creating eval cases, and launching another review.

**Validation:** This revision uses the orchestrator's supplied UI evidence.
No browser, app, API, dry run or recording was opened or executed for this edit.
Runtime completion and visual placement remain for the orchestrator to check.
