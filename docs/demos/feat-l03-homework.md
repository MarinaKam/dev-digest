# Demo: L03 homework — Smart Diff

Scenario for the `demo-video` skill, branch `feat/l03-homework`. The homework
asks for one video of 1–3 minutes that follows "How to check" of the task; it
goes first under "Screenshots / Demo" in the pull request. Lines that start
with `Caption:` appear on screen. Files go to `demo/feat-l03-homework/`
(git-ignored).

Setup: stack running (`./scripts/dev.sh`), 1440x900, dark theme. Plan:
`docs/plans/smart-diff.md`.

Test pull request: `MarinaKam/dev-digest` #6 (L01 homework), already imported.
It holds every role the task asks for: 4 lock files (`client/pnpm-lock.yaml`,
`server/pnpm-lock.yaml`, `e2e/package-lock.json`,
`reviewer-core/package-lock.json`), logic in `server/src/` and `client/src/`,
tests, config and barrel files, docs. PR #21 has no review yet and shows the
state before any review.

---

## Video 1 — Smart Diff: role groups, findings in the diff, Original order

**Status:** ✅ recorded 2026-11-29 · [01-smart-diff.mp4](../../demo/feat-l03-homework/01-smart-diff.mp4) · 76 s

**Preconditions:** PRs #6 and #21 of `MarinaKam/dev-digest` are imported; PR
#21 has no review; the five review agents are enabled. PR #6 already carries
findings of an earlier run, so its counters show before the new run.
**Changes data:** one "Run all enabled agents" review of PR #6 (paid, five
model calls) and one accepted finding.

1. Open `/repos/<repoId>/pulls/21?tab=diff`, hover the note under the header.
   Caption: Before any review: files are already grouped, no zero counters
2. Open `/repos/<repoId>/pulls/6?tab=diff`.
   Caption: Test PR #6: lock files, logic, tests, config and docs
3. Click **Core logic**, **Tests** and **Wiring** to fold them.
   Caption: Five groups in order core → tests → wiring → docs → boilerplate, with file counts
4. Hover **Docs**.
   Caption: Docs and Boilerplate open collapsed
5. Click **Boilerplate**, then fold it again.
   Caption: The lock files are classified as Boilerplate
6. Click **Run Review**, then **Run all enabled agents** **(changes data)**.
   Caption: Review running — the tab stays on Files changed
7. *(off camera)* Wait until every agent finishes (up to 15 min).
8. Hover **Core logic**.
   Caption: Review done, no reload: red dot + number = files with findings
9. Open **Core logic**, centre the first file with a dot and hover the dot.
   Caption: A dot marks the file with findings; the speech bubble stays for GitHub comments
10. Scroll to the line with the severity label.
    Caption: Colour bar + severity label on the line, the finding card right under it
11. Click **Accept** on the card **(changes data)**.
    Caption: Accept and Dismiss work here and change the finding
12. Click **Hide comments**, then **Show comments**.
    Caption: One toggle hides GitHub comments and finding cards; the markers stay
13. Click **Original order**, then **Smart order**.
    Caption: Grouping is plain path rules in code: no model call, works before any review
