# Demo: Project Context — repository docs attached to review agents

Scenario for the `demo-video` skill, branch `feat/l05-lab`. Each `## Video N` becomes one file in
`demo/feat-l05-lab/` (git-ignored). Lines that start with `Caption:` appear on screen.

Setup for every video: stack running (`./scripts/dev.sh`), 1440x900, dark theme, migration
`0017` applied to the development database (`cd server && pnpm db:migrate`).

---

## Video 1 — Project Context: every spec and doc of the repository in one place

**Status:** ✅ recorded 2026-12-06 · [01-project-context.mp4](../../demo/feat-l05-lab/01-project-context.mp4) · 15 s

**Preconditions:** repository `MarinaKam/image-parser-lab` imported and cloned; its clone holds
`docs/ARCHITECTURE.md`, `docs/INVARIANTS.md` and three more documents under `docs/`.
**Changes data:** nothing (Edit is opened and cancelled, nothing is saved).

1. Open `/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/context`.
   Caption: Project Context lists every spec, doc and insight of the repo
2. Hover the footer "● 5 documents · ≈ 15.3k tokens total".
   Caption: Each document shows its size in tokens; the footer sums them
3. Type `INVAR` into **Filter by path…**.
   Caption: Filter by path to find a document fast
4. Click `docs/INVARIANTS.md`. The rendered markdown opens on the right.
   Caption: Preview renders the document as the reviewer will read it
5. Click **Edit**. The raw text and the local-copy warning appear.
   Caption: Edit saves only DevDigest's local copy, never the repository
6. Click **Preview** to leave Edit without saving.
   Caption: Nothing changed: Save stays disabled until the text differs

---

## Video 2 — Agent Context tab: attach documents to a reviewer in order

**Status:** ✅ recorded 2026-12-06 · [02-agent-context-tab.mp4](../../demo/feat-l05-lab/02-agent-context-tab.mp4) · 17 s

**Preconditions:** agent `General Reviewer` exists with no attached documents; the active
repository is `MarinaKam/image-parser-lab` (set by opening Video 1's page first).
**Changes data:** `General Reviewer` gets the attachment list
`[docs/ARCHITECTURE.md, docs/INVARIANTS.md]` (no version bump).

1. Open `/agents/f5ffc7c4-3e97-4a19-8116-7391a51d6f51`, click the **Context** tab.
   Caption: The Context tab lists the active repository's documents
2. Click the checkbox `docs/ARCHITECTURE.md` **(changes data)**.
   Caption: Attach a document: it is sent with every review this agent runs
3. Click the checkbox `docs/INVARIANTS.md` **(changes data)**.
   Caption: Order matters: documents are sent in the order they were attached
4. Hover the badge "2 of 5 attached" and the footer "≈ 3.1k tokens per run".
   Caption: The footer shows what the attached documents cost per run
5. Click **Preview** on `docs/INVARIANTS.md`. The preview drawer opens.
   Caption: Preview a document before deciding to attach it
6. Close the drawer.
   Caption: Attachments are stored outside versions: the agent version stays

---

## Video 3 — Review run: the attached documents reach the model and the trace

**Status:** ✅ recorded 2026-12-06 · [03-review-run-trace.mp4](../../demo/feat-l05-lab/03-review-run-trace.mp4) · 12 s

**Preconditions:** Video 2 recorded (General Reviewer has both documents attached); a
finished `General Reviewer` run on pull request #9 of `MarinaKam/image-parser-lab`, started
with both documents attached (Run Review ▾ → General Reviewer, done off camera on
2026-12-06: one paid call, $0.00283, 3 findings).
**Changes data:** nothing (the run was made before recording; the video opens its trace).

1. Open `/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/pulls/9`, tab **Agent runs**.
   Caption: General Reviewer reviewed PR #9 with two documents attached
2. Hover the finished run (**reviewed**).
   Caption: The documents were read fresh from the clone for this run
3. Click **Open run trace & logs** on that run.
4. Hover the row **Specs read**: `docs/ARCHITECTURE.md docs/INVARIANTS.md · 3.1k tokens`.
   Caption: Specs read lists the documents sent and their token total
5. Expand **Prompt assembly**, then **Project context — attached specs (untrusted)**.
   Caption: Each document is sent as an untrusted block labelled with its path

**Not filmed:** whether a finding cites a document path (AC-28): the model's answer varies per
run, so it is checked in the trace and findings after recording, not staged on camera.

---

## Video 4 — Onboarding Tour: a grounded tour of an unfamiliar repository in one model call

**Status:** ✅ recorded 2026-12-06 · [04-onboarding-tour.mp4](../../demo/feat-l05-lab/04-onboarding-tour.mp4) · 24 s

**Preconditions:** repository `MarinaKam/axiom-lab` cloned with a `full` index (59 files);
a tour already stored for it (the skeleton of the failed first attempt on 2026-12-07); an
OpenRouter key in Settings for the default Onboarding Tour model.
**Changes data:** step 2 — one paid model call (about 1,200 input tokens) and the stored tour
of `axiom-lab` is replaced (one `onboarding` row).

1. Open `/repos/8ec5f9e6-113b-4b22-9aeb-9ec2c864bc2f/onboarding`.
   Caption: Onboarding Tour sits in the sidebar between Pull Requests and Context
2. Click **Regenerate** in the header **(changes data)**.
   Caption: One model call writes the tour over facts read from the index
3. *(off camera)* Wait until **Generating…** is gone and the tour is shown.
4. Hover the subline (files indexed, last refreshed, model · cost).
   Caption: The header shows how many files fed the tour, the model and the cost
5. Hover **On this page** (five sections).
   Caption: Five sections, each collapsible, in a fixed order
6. Scroll to **Architecture overview**.
   Caption: The overview is written over the real stack, folders and manifests
7. Scroll to **Critical paths**.
   Caption: Critical paths come from the import graph, ranked by PageRank
8. Scroll to **How to run locally** and click **Copy** on the first command.
   Caption: Run commands come from the manifests; Copy takes only the command
9. Scroll to **Guided reading path**.
   Caption: Read these files first: the top of the rank, each with a reason
10. Scroll to **First tasks**.
    Caption: Up to three starter tasks, each scoped to a real file or folder

**Not filmed:** the log line of the generation (`onboarding generation`, `llm_calls: 1`,
`cost_usd`) — checked in the API log after recording (AC-27, AC-30).

---

## Video 5 — Onboarding Tour without the model: an honest skeleton

**Status:** ✅ recorded 2026-12-06 · [05-onboarding-skeleton.mp4](../../demo/feat-l05-lab/05-onboarding-skeleton.mp4) · 13 s

**Preconditions:** repository `MarinaKam/image-parser-lab` cloned; its index is `partial`
with reason `no_files` (no JS/TS files, so no ranked files); its skeleton tour is already stored
(first recording attempt, 2026-12-07).
**Changes data:** step 2 — the skeleton tour of `image-parser-lab` is written again (one
`onboarding` row); no model call, no cost.

1. Open `/repos/c742cd78-cd7c-4402-b01f-83e049ca90ff/onboarding`.
   Caption: This repository's index has no ranked files
2. Click **Regenerate** in the header **(changes data)**.
   Caption: Without ranked files the model is not called at all
3. Wait for the banner **Facts only**.
   Caption: The banner names the reason in words, with Regenerate
4. Hover the subline (**no model call**).
   Caption: No model call, so no cost — the page says so
5. Collapse **Architecture overview**, then scroll to **First tasks**.
   Caption: Facts are kept; tasks need the model, so the section says so
