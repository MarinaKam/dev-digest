# Demo: L03 homework — Smart Diff

Scenario for the `demo-video` skill, branch `feat/l03-homework`. The homework
asks for one video of 1–3 minutes that follows "How to check" of the task; it
goes first under "Screenshots / Demo" in the pull request. The two parts below
are recorded separately (the review run is cut between them) and joined into
one file. Lines that start with `Caption:` appear on screen. Files go to
`demo/feat-l03-homework/` (git-ignored).

Setup: stack running (`./scripts/dev.sh`), 1440x900, dark theme. Plan:
`docs/plans/smart-diff.md`.

Test pull request: `MarinaKam/dev-digest` #6 (L01 homework), already imported.
It holds every role the task asks for: 4 lock files (`client/pnpm-lock.yaml`,
`server/pnpm-lock.yaml`, `e2e/package-lock.json`,
`reviewer-core/package-lock.json`), logic in `server/src/` and `client/src/`,
tests, config and barrel files, docs.

---

## Video 1 — Groups by role, then Run review

**Status:** ⏳ not recorded

**Preconditions:** PR #6 of `MarinaKam/dev-digest` is imported; General
Reviewer is enabled.
**Changes data:** one General Reviewer run on PR #6 (paid, one model call).

1. Open `/repos/<repoId>/pulls/6?tab=diff`.
   Caption: Files changed now reads in role order, not GitHub order
2. Click **Core logic**, **Tests** and **Wiring** to fold them.
   Caption: Five groups: Core, Tests, Wiring, Docs, Boilerplate, each with its file count
3. Hover **Docs** and **Boilerplate**.
   Caption: Docs and Boilerplate open collapsed — skim them last
4. Click **Boilerplate**.
   Caption: The lock files land in Boilerplate
5. Click **Run Review**, then **General Reviewer** **(changes data)**.
   Caption: Run a review; its findings come back into this diff
6. *(off camera)* Wait until the run finishes (up to 6 min).
7. Hold on the group headers.
   Caption: Red dot + number = how many files in the group have findings

## Video 2 — Findings under the code line, Original order

**Status:** ⏳ not recorded

**Preconditions:** Video 1 recorded (the run left findings on PR #6).
**Changes data:** nothing.

1. Open `/repos/<repoId>/pulls/6?tab=diff`, fold the open groups.
   Caption: After the review: counters on groups, a dot on each file with findings
2. Open the group with findings and hover the file with the dot.
   Caption: The dot marks the file; the speech bubble counter stays for GitHub comments
3. Open that file and centre the finding line.
   Caption: Under the line: severity, title, why, fix, Accept and Dismiss
4. Click **Original order**.
   Caption: Original order gives back GitHub's flat list, findings included
5. Click **Smart order**.
   Caption: Grouping is plain path rules in code: no model call, works before any review
