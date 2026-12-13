# Demo: L03 follow-ups — intent step in the run log

Scenario for the `demo-video` skill, branch `feat/l03-mentor-followups`. It
shows the mentor's second point: the run log of a review shows the intent
model, the token estimate and the intent sources. Lines that start with
`Caption:` appear on screen. Files go to `demo/feat-l03-mentor-followups/`
(git-ignored).

Setup: stack running (`./scripts/dev.sh`), 1440x900, dark theme. Plan:
`docs/plans/l03-mentor-followups.md`.

---

## Video 1 — Intent model, tokens and sources in the run log

**Status:** ✅ recorded 2026-11-30 · [01-intent-run-log.mp4](../../demo/feat-l03-mentor-followups/01-intent-run-log.mp4) · 32 s

**Preconditions:** PR #26 of `MarinaKam/dev-digest` is imported and was
reviewed once with "Run all enabled agents" (the first run computed the intent,
so its log shows a fresh classification).
**Changes data:** one General Reviewer run on PR #26 (paid, one model call).

1. Open `/repos/<repoId>/pulls/26?tab=findings`.
   Caption: L03 follow-ups: the intent step now explains itself in the run log
2. Click **Open run trace & logs** on the first run, then **log**.
   Caption: First run: the intent was classified fresh
3. Hover the `Intent ready` line.
   Caption: Which model classified the intent
4. Hover the `Intent tokens` line.
   Caption: Token estimate: the classifier got ~8% of the full diff
5. Hover the `Intent sources` line.
   Caption: Every source with its status; unreadable ones say why
6. Close the drawer. Click **Run Review**, then **General Reviewer**
   **(changes data)**.
   Caption: A second review reuses the stored intent
7. *(off camera)* Wait until the run finishes.
8. Open the newest run's **log**, hover the `Intent loaded from cache` line.
   Caption: Cache hit: no model call, sources still listed
