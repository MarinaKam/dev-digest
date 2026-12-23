# Demo: Agent Performance

Scenario for `demo-video`, branch `feat/agent-performance`.
Flow: `demo/feat-agent-performance/01-agent-performance.flow.json` (git-ignored).
One video, 16 story steps compiled into 23 atomic flow entries (commands and captions).
Setup: 1440x900, dark theme, English UI. Recorded length: 21 seconds.

## Video 1 — Agent Performance: every agent in one place

**Status:** ✅ recorded 2026-12-22 · [video in pull request 53](https://github.com/user-attachments/assets/6eaaa7d5-72c1-4e79-b6af-54d9396dfc6d) · 21 s

**Preconditions:** The existing default period contains runs and counted costs.
Security Reviewer (`b407e233-6821-432c-9663-cade02f085e4`) exists, has recent
completed runs with findings counts, and its first available **View trace** opens
a completed run with a stored trace. At least one agent has 1–19 decisions so
**Small sample** is visible. Both cost breakdowns contain data. The **1 day**
period has no runs across the workspace. All of this held when the video was recorded.
**Setup** selects the public repository, so no private repository name is on screen.

**Changes data:** Nothing. Sorting, expansion, navigation, drawer visibility and
period selection change only UI/URL state. No new run or model call is started.

Start at `/agent-performance`; `startWait` is `wait --text "General Reviewer"`.

1. Show the ready Agent Performance page.
   Caption: Agent Performance: every agent in one place
2. Show the four KPI cards: Total runs, Total cost, Avg accept rate (including
   accepted / total decisions), and Most active agent.
   Caption: Runs, cost, accept rate and the most active agent
3. Click **Accept rate** to sort.
   Caption: Small samples are marked beside acceptance rates
4. Click **Expand Security Reviewer**.
   Caption: Recent findings per completed run reveal the trend
5. Click **Collapse Security Reviewer** (confirmed in the code).
6. Center **Cost breakdown** within `main`.
   Caption: By agent and by model: both add up to the total
7. Scroll the Security Reviewer row back into view within `main`.
8. Click its **View** link using
   `main a[href^="/agents/b407e233-6821-432c-9663-cade02f085e4"][href*="tab=stats"]`.
9. Wait for **Avg cost / run**.
   Caption: Same numbers in the agent Stats tab
10. Center **Run history** within `main`.
11. Click the first **View trace** button in the Run history table.
12. Wait for **Agent run**.
    Caption: The stored trace opens without starting a new run
13. Close the RunTraceDrawer with its accessible button label **Close**.
14. Click **Back to Agent Performance** and wait for **Total runs**.
15. Click **1 day** and wait for **No runs in this period**.
16. Show the explicit empty-period message.
    Caption: An empty period says so and shows no invented cost

## Locator notes and validation

- Strings are checked against `client/messages/en/agentPerformance.json`,
  `client/messages/en/runs.json`, PerformanceSummary, PerformanceTable,
  PerformanceRunHistory and RunTraceDrawer. RunTraceDrawer uses the shared
  Drawer, whose close IconBtn has the accessible label **Close**.
- Section labels are uppercase through CSS. Scroll targets use their
  actual mixed-case text, with searches scoped to `main`; scrollIntoView
  scrolls the enclosing main element. No window scroll or `:has-text` is used.
- The first button in the Run history table body is **View trace**; pagination
  controls are outside the table. This uses flow.md's `find first` form.
- The View link preserves the period for Stats. Cost breakdown captions refer
  to unrounded recorded totals; displayed rounding can differ.
- The dry run passed all 23 entries before the recording. The frames were checked: no error page,
  no secret, no private repository name.
- The table header button is named `ACCEPT RATE` in the accessibility tree.
