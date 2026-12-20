# Demo: L06 follow-up — Run case, Run all evals and the full dashboard

Scenario for the `demo-video` skill, branch `fix/l06-mentor-followups`. The one `## Video 1` becomes one
file in `demo/fix-l06-mentor-followups/` (git-ignored). Lines that start with `Caption:` appear on screen.
It answers the two notes of the mentor review about the screens.

Setup: stack running (`./scripts/dev.sh`) on this branch, migration `0019` applied, 1440x900, dark theme.

---

## Video 1 — Try a case before saving it, then run the whole set

**Status:** ✅ recorded 2026-12-19 · [01-run-case.mp4](../../demo/fix-l06-mentor-followups/01-run-case.mp4) · 35 s

**Preconditions:** repo `MarinaKam/dev-digest`, pull request #6 with the accepted Test Quality Reviewer
finding "currentFindings helper has no unit tests"; that agent has no eval cases yet; no run and no test
run in progress.
**Changes data:** one test run (one paid model call), the first case of the Test Quality Reviewer, one paid
run over its set of one case.
**Why this small case:** a large diff can take the model up to its 12-minute limit.

1. Open pull request #6, tab **Agent runs**, the accepted finding, and click **Turn into eval case**.
   Caption: An accepted finding becomes an eval case
2. Keep the suggested case name.
   Caption: Run case tries it before anything is saved
3. Click **Run case** **(changes data)**.
   Caption: One model call; Save and Cancel stay usable
4. *(off camera)* Wait until the result is shown (up to 12 min).
5. Hold on the result.
   Caption: The result and the findings, right in the dialog
6. Click **Save case** **(changes data)**.
7. Open the Test Quality Reviewer, tab **Evals**, and scroll to the new case.
   Caption: The new case appears with its result, marked "test run"
8. Click **Run all evals**.
   Caption: One click for the whole set, with the number of calls first
9. Click **Start run** **(changes data)**.
   Caption: The run goes on in the background
    *(off camera)* Wait until the run is finished (up to 25 min).
    Caption: The run is done: metrics and outcomes update by themselves
10. Click **View full dashboard**.
    Caption: The agent's page: metrics, trend, history and comparison

**Not filmed:** a refused or failed test run, a content change after the test run, a lost result (covered by
tests; the failed one was seen in the UI check).
