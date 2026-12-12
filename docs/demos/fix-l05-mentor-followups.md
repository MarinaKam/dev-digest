# Demo: L05 in one video — PR Brief, Project Context with Reindex, Onboarding Tour

Scenario for the `demo-video` skill, branch `fix/l05-mentor-followups`. The one `## Video 1` becomes one
file in `demo/fix-l05-mentor-followups/` (git-ignored). Lines that start with `Caption:` appear on screen.
It answers the mentor's note on the homework: one video that shows every L05 feature, 1.5 to 3 minutes.

Setup: stack running (`./scripts/dev.sh`) on this branch, 1440x900, dark theme.

---

## Video 1 — L05: a brief for a cold pull request, the context behind it, and a tour of the repo

**Status:** ✅ recorded 2026-12-12 · [l05-features.mp4](../../demo/fix-l05-mentor-followups/l05-features.mp4) · 64 s

**Preconditions:**
- `MarinaKam/dev-digest` is imported with a full index (734 files); PR #34 has a finished review and no
  stored brief. A key for the `risk_brief` model is set in Settings.
- `MarinaKam/image-parser-lab` is imported, its clone lists 5 documents, and no document has a local edit.
- `General Reviewer` has documents of that repository attached.
- An Onboarding Tour is stored for `dev-digest`.

**Changes data:** scene 1 makes one paid model call and stores one brief for `dev-digest` PR #34; scene 4
syncs the `image-parser-lab` clone with GitHub (`reset --hard`) and refreshes its index. Nothing is pushed.

### Scene 1 — PR Brief: generate and read

1. Open `dev-digest` PR #34, tab **Overview**.
   Caption: PR Brief: why a pull request exists and where it can break
2. Click **Generate brief** **(changes data)**.
   Caption: One model call over ready facts
3. *(off camera)* Wait until the brief is shown (up to 1 min).
4. Hover the banner.
   Caption: Summary, the latest verdict and score, and the cost of the brief
5. Hover **Intent**, then **Blast radius**.
   Caption: Intent and Blast radius stand next to the brief
6. Expand the first entry of **Risk areas**.
   Caption: Each risk names its file and explains itself
7. Scroll to **Review focus — read these first**.
   Caption: The model gets facts, not diff code: cheaper, and paths are checked

### Scene 2 — From the brief to the code, and back from the cache

1. Click the first item of **Review focus**.
   Caption: One click opens Files changed at that line
2. Reload the **Overview** tab.
   Caption: After a reload the brief comes from the cache, with no new call

### Scene 3 — The process documents of the homework

1. Open `specs/2026-12-06-pr-brief.md` on GitHub.
   Caption: The spec was written by spec-creator, before the code
2. Open `docs/plans/pr-brief.md` on GitHub.
   Caption: The plan by implementation-planner, reviewed by a model of another family
3. Open the plan-verifier comment of pull request #35.
   Caption: plan-verifier report: no open requirements

### Scene 4 — Project Context: Download and Reindex

1. Open **Project Context** of `image-parser-lab`.
   Caption: Project Context: the documents reviewers can be given
2. Type `INVAR` into the filter, then clear it.
   Caption: Filter by path, read or edit a document
3. Hover **Download**.
   Caption: Download saves the open document as markdown
4. Click **Reindex**. The dialog opens.
   Caption: Reindex warns first: edits made in DevDigest are replaced
5. Click **Reindex from GitHub** **(changes data)** and wait until the list is fresh.
   Caption: The server synced the clone with GitHub; the list is fresh, no restart
6. Open the **Context** tab of `General Reviewer`.
   Caption: Attached documents go into every run of this agent, in this order

### Scene 5 — Onboarding Tour

1. Open **Onboarding Tour** of `dev-digest`.
   Caption: Onboarding Tour: five sections over facts from the index
2. Scroll to **Critical paths**.
   Caption: Critical paths: what matters most, ranked by the import graph
3. Scroll to **Guided reading path**.
   Caption: Guided reading path: what to open first in an unfamiliar repository

**Not filmed:** a new file arriving with Reindex (the clone already matched GitHub; the integration test
covers it), the stale marker after a new commit, a failed sync (502) and the download itself (checked by
hand: the saved file is identical to the document).
