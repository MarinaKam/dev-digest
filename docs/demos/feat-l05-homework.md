# Demo: PR Why + Risk Brief — one block that says why a pull request exists and where it can break

Scenario for the `demo-video` skill, branch `feat/l05-homework`. The one `## Video 1` becomes one file in
`demo/feat-l05-homework/` (git-ignored). Lines that start with `Caption:` appear on screen.
Draft only: the recording happens later with the user, before `/pr-self-review`.
The course asks for ONE video of 1–3 minutes (`docs/plans/pr-brief/hw-requirements.md` section 4), so
every scene below is part of Video 1.

Setup: stack running (`./scripts/dev.sh`), 1440x900, dark theme. Open a pull
request whose detail was already opened once, so its `pr_files` are stored: the seed repo
`acme/payments-api` may fail the GitHub access check, and the blast radius reads `pr_files`.
`<repoId>` and `<number>` are resolved from `GET /repos` and the pull request list before
compiling the flow.

Steps marked **(changes data)** need the user's yes for the recording itself. Generate and
Refresh brief make one paid model call each (feature `risk_brief`, default openai / gpt-4.1)
and write one stored brief row.

---

## Video 1 — PR Brief: generate, read, navigate, reload, stale and refresh, PR documents (AC-1, AC-2, AC-5, AC-23, AC-25, AC-26, AC-28, AC-29, AC-31, AC-35, AC-38, AC-39, AC-40)

**Status:** ✅ recorded 2026-12-06 · [01-pr-brief.mp4](../../demo/feat-l05-homework/01-pr-brief.mp4) · 37 s

**Test PR:** `MarinaKam/image-parser-lab` #10 (`/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/10`), chosen by
the user; it is the open PR and gets scene 6. Scenes 1–5 use the merged PR #9 of the same repo
(`/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/9`): #10 already has a stored brief, so the empty
"Generate brief" state cannot be filmed on it without deleting data, and #10 has no review, so its banner
shows no verdict or score. Criteria, from the course's "Test PR" section
(`docs/plans/pr-brief/hw-requirements.md` section 2):
- the fork's Intent (L03) and Blast radius (L04) already work for it, so the brief has facts to collect;
- it touches something risky: config, a new dependency in `package.json`, a shared helper or a migration;
- at least one spec is attached to an enabled agent or skill through its context paths, so the brief
  can use it (attached specs are the union of those paths, AC-13; without them the brief says
  "specs" is missing).

**Preconditions:**
- PR #9 (scenes 1–5): opened detail (7 files), an Intent stored (its review run log says "Intent loaded
  from cache"), one completed review (score 73, so the verdict banner shows), no brief stored. A model key
  for the default provider in Settings.
- PR #10 (scene 6): opened detail (11 files), an Intent stored, a brief stored for head `ac01575`
  (generated before the changed-line ranges, so its focus items read `:1`). The Refresh in scene 6 replaces it.
- Blast radius for both PRs is degraded ("Incomplete index", 0 symbols): the image-parser-lab index is
  partial. A full index needs Resync, which is the user's decision.
- At least one focus item names a file in the diff, and one Risk areas ref or blast entry names a file
  that is not in the diff. Not met today: every ref of the #10 brief is in its diff and the blast has no
  entries; scene 4 is filmed only if the brief generated in scene 1 has such a ref.
- The user pushes a new commit to PR #10 before the recording starts (scene 6, filmed last). A page reload does not
  move `pull_requests.head_sha`: `PullsService.refreshDetail` does not update it (plan
  `docs/plans/pr-brief.md`, D-plan-2). The column moves only when the PR list is synced, in
  `PullsService.list` (`server/src/modules/pulls/service.ts:71`) or in a manual poll
  (`server/src/modules/polling/service.ts:21`). Scene 6 therefore triggers and awaits that sync before
  showing the stale marker.
- Scene 7 happens after the pull request is opened: `spec.md`, `plan.md` and the plan-verifier report
  must already be in it (`specs/2026-12-06-pr-brief.md`, `docs/plans/pr-brief.md`).

**Changes data:** scene 1 — one paid model call and one stored brief; scene 6 — the PR-list sync
rewrites the stored pull request rows, then one more paid model call replaces the stored brief.

**Timing estimate (on camera; off-camera waits are cut from the video):**

| Scene | What | Seconds |
|---|---|---|
| 1 | Generate | 15 |
| 2 | Read the brief | 45 |
| 3 | Focus and risk click land on the line | 30 |
| 4 | Blast-only file message | 10 |
| 5 | Reload shows the cached brief | 10 |
| 6 | Stale after a new commit, refresh | 25 |
| 7 | PR documents on GitHub | 25 |
| | **Total** | **160 (≤ 180)** |

### Scene 1 — Generate (AC-1, AC-2, AC-5)

1. Open PR #9 (`/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/9`), tab **Overview**. Scenes 2–5 stay on it.
   Caption: No brief yet: the block offers to generate one
2. Click **Generate brief** **(changes data)** — needs the user's approval.
   Caption: One model call turns Intent, blast and diff statistics into a brief
3. Hold on the skeleton (the banner is busy, Risk areas and Review focus show placeholders).
   Caption: A skeleton keeps the layout while the brief is written
4. *(off camera)* Wait until the skeleton is gone and the brief is shown (up to 1 min).

### Scene 2 — Read the brief (AC-28, AC-29, AC-31, AC-35)

1. Hover the banner: verdict, score ring, findings and blockers counts, summary, cost line.
   Caption: The banner shows the verdict, the score and what the brief cost
2. Move to the **Intent** card and the **Blast radius** card next to the brief: Intent with Risk areas under it, Blast radius beside it.
   Caption: Intent and Blast radius stand beside the brief, ready facts
3. Click the title of the first entry under **Risk areas**. It expands.
   Caption: Each risk expands to its reason and the code it points at
4. Scroll to **Review focus — read these first**. Hover the count badge.
   Caption: The review focus counts the places to read first
5. Hover the missing-input lines, if shown (for example "Generated without specs: none attached to this repo").
   Caption: Missing inputs are named, never hidden
6. Caption only, over the brief.
   Caption: The model gets ready facts, not diff code: one call, no hunk bodies

The facts the model receives are the stored Intent, the blast summary, the diff statistics, the PR text and
the attached specs; hunk bodies are never sent (`specs/2026-12-06-pr-brief.md`, AC-8 and AC-9).

### Scene 3 — A focus item and a risk land on the line (AC-38, AC-39)

1. Click the first focus item under **Review focus — read these first**. The URL becomes `?tab=diff&file=<path>&line=<n>`.
   Caption: One click opens Files changed at that line
2. Hold on the highlighted row in the opened file card.
   Caption: The file opens, the line is highlighted and scrolled to
3. Go back to **Overview**, expand a risk under **Risk areas**, click a ref `path:start-end` that is in the diff.
   Caption: Risk refs land on the same line

### Scene 4 — A file outside the diff says so (AC-40)

On PR #9, only if the brief from scene 1 has a ref outside the diff (the blast has no entries); otherwise
this scene moves to **Not filmed**.

1. Go back to **Overview**, click a ref or blast entry whose file is not in the diff.
   Caption: A file outside the diff says so and leaves the page as it is
2. Hold on the inline message "File not in this PR's diff".
   Caption: Blast-only files are named, not linked to nothing

### Scene 5 — Reload shows the cached brief (AC-23)

1. Reload the page (PR #9, `/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/9`, tab **Overview**). Hold on the first frames.
   Caption: Reload: the brief is back at once, no skeleton, no new call
2. Hold on the banner and the cost line: they equal the ones from scene 2.
   Caption: The same brief is served from the cache

### Scene 6 — Stale after a new commit, then refresh (AC-25, AC-26)

1. *(off camera)* Before the recording starts, the user pushes a new commit to PR #10. Then trigger the PR-list sync and wait for it:
   open the repo's pull request list (`PullsService.list` syncs from GitHub first) **(changes data)** — the
   sync rewrites the stored pull request rows, including `head_sha`. Open PR #10 (`/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/10`).
2. Hover the marker "Stale — generated for <7-char sha>".
   Caption: A new commit marks the brief stale and names its commit
3. Click **Refresh brief** **(changes data)** — needs the user's approval.
   Caption: Refresh writes a new brief for the current head
4. *(off camera)* Wait until the skeleton is gone and the stale marker has disappeared (up to 1 min).
5. Hover the banner cost line.
   Caption: The new brief shows its own cost

### Scene 7 — PR documents on GitHub (after the pull request is opened)

This scene is recorded after `gh pr create`, on the pull request page on GitHub, not in the app. If the
runner's browser session is signed out of GitHub, the user films this scene separately.

1. Open the pull request, tab **Files changed**. Show `specs/2026-12-06-pr-brief.md` and `docs/plans/pr-brief.md` in the list.
   Caption: The PR carries the spec and the plan, written by the agents
2. Show the plan-verifier report in the PR (in the description or a comment, where the user attached it).
   Caption: The plan-verifier report: every requirement is covered

**Not filmed:** the 10-per-minute rate limit of `POST /pulls/:id/brief` (AC-27 evidence is the
route test); a failed generation (needs the model to fail, not staged); a line outside the shown lines of
an opened file (note "Line N is not among the shown lines of this diff.") — needs a brief with such a line,
checked in the component test.
