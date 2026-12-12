# Demo: L05 in one video — PR Brief, Project Context with Reindex, Onboarding Tour

Scenario for the `demo-video` skill, branch `fix/l05-mentor-followups`. The one `## Video 1` becomes one
file in `demo/fix-l05-mentor-followups/` (git-ignored). Lines that start with `Caption:` appear on screen.
It answers the mentor's note on the homework: one video that shows every L05 feature, 1.5 to 3 minutes.

Setup: stack running (`./scripts/dev.sh`) on this branch, 1440x900, dark theme.

---

## Video 1 — L05: a brief for a cold pull request, the context behind it, and a tour of the repo

**Status:** ⏳ not recorded

**Preconditions:**
- `MarinaKam/dev-digest` is imported with a full index (734 files); PR #34 has a finished review and no
  stored brief. A key for the `risk_brief` model is set in Settings.
- `MarinaKam/image-parser-lab` is imported, its clone lists 5 documents, and no document has a local edit.
- The user adds one markdown file under `docs/` to the default branch of `image-parser-lab` on GitHub after
  the clone was last synced, so Reindex has a new file to bring.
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

### Scene 3 — The process documents in the homework PR

1. Open `https://github.com/MarinaKam/dev-digest/pull/35/files`, show `specs/2026-12-06-pr-brief.md` and
   `docs/plans/pr-brief.md`.
   Caption: The spec and the plan were written by agents, before the code
2. Open the plan-verifier comment of that pull request.
   Caption: plan-verifier: no open requirements

### Scene 4 — Project Context: Reindex and Download

1. Open **Project Context** of `image-parser-lab`.
   Caption: Project Context: the documents reviewers can be given
2. Hover the footer with the document count.
   Caption: Five documents in the local clone
3. Click **Reindex**. The dialog opens.
   Caption: Reindex warns first: edits made in DevDigest are replaced
4. Click **Reindex from GitHub** **(changes data)**.
   Caption: The server syncs the clone with GitHub
5. *(off camera)* Wait until the new document is in the list.
6. Select the new document.
   Caption: The new file is here, with no restart
7. Hover **Download**.
   Caption: Download saves the open document as markdown
8. Open an agent's **Context** tab.
   Caption: Attached documents go into every run of this agent, in this order

### Scene 5 — Onboarding Tour

1. Open **Onboarding Tour** of `dev-digest`.
   Caption: Onboarding Tour: five sections over facts from the index
2. Scroll to **Critical paths**, then to **Guided reading path**.
   Caption: What matters most, and what to read first

**Not filmed:** the stale marker after a new commit, a failed sync (502) and the click on Download itself
(the browser's file dialog is outside the page); all three are covered by tests.
