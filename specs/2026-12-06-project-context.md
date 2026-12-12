# Spec: Project Context
Spec ID: SPEC-2026-12-06-project-context
Status: approved
Supersedes: none

Design source: the course design bundle `Dev Digest L05/` (JSX sources
`context_docs.jsx`, `data_context.jsx`, `screen_tour_context.jsx`,
`screen_agents.jsx`, `screen_skills.jsx`, `screen_trace.jsx`, `data2.jsx`),
cited below as `<file>:<line>`. The design's mock data is not consistent
between screens and does not settle behaviour rules.

## Problem and user

**Who.** A reviewer-agent author (the DevDigest user who configures agents and
skills in the Skills Lab) and anyone who reads a run's trace.

**Today.**
- A repository keeps its rules in markdown (`specs/`, `docs/`, `insights/`),
  but an agent cannot use them: the run executor never fills the engine's
  project-context slot. `specs_read` is always `[]` and no `specs` part is
  passed to the engine (`server/src/modules/reviews/run-executor.ts:271-299`,
  `:389`).
- The engine already has the slot: `PromptParts.specs?: string[]`, rendered as
  `## Project context` with one `<untrusted source="spec-N">` block per entry,
  between the repo skeleton and the callers
  (`reviewer-core/src/prompt.ts:127`, `:219-222`, `:249`). The label carries
  an index, not the document path, so the model cannot name the document it
  relied on.
- The trace contract already carries `prompt_assembly.specs` (text) and
  `specs_read: string[]` (`server/src/vendor/shared/contracts/trace.ts:49`,
  `:95`), and the run drawer already renders both: a "Specs read" row and a
  "Project context (dynamic)" prompt block shown only when the text is not null
  (`client/.../RunTraceDrawer/_components/TraceBody/TraceBody.tsx:66-77`,
  `:112-114`; label in `client/messages/en/runs.json:52`).
- Starter scaffolding exists without a server: a `SpecFile` contract
  (`server/src/vendor/shared/contracts/platform.ts:298`), a client hook for
  `GET /repos/:id/context` and `POST /repos/:id/context/reindex`
  (`client/src/lib/hooks/context.ts:14-28`), and messages for a "Project
  Context" page with a preview/edit mode (`client/messages/en/context.json`).
  No server module serves them (`server/src/modules/` has no context module)
  and the sidebar has no Project Context item
  (`client/src/vendor/ui/nav.ts:20-40`).
- The clone's working tree changes only on a manual Re-analyze: the one
  `reset --hard` is `SimpleGit.sync`
  (`server/src/adapters/git/simple-git.ts:153`), called only by
  `RepoIntelService.resyncRepo` (`server/src/modules/repo-intel/service.ts:141`,
  `:149`) through the `RESYNC_JOB_KIND` job that only `POST /repos/:id/resync`
  enqueues (`server/src/modules/repo-intel/routes.ts:61`). Cloning an existing
  repo again only fetches (`server/src/adapters/git/simple-git.ts:106-109`).
  So a file written into the working tree stays until the user re-analyzes.

**Why now.** Course lab L05 (Spec-Driven Development), feature 1 "Project
Context Folder": the smallest feature that shows whether a written spec
changes what the reviewer reports.

## Goals / Non-goals

### Goals
- G1. The user sees every markdown document of the active repository that
  lives under the configured context roots, can read it, and can edit an
  existing one in DevDigest's local copy.
- G2. The user attaches documents to an agent and to a skill by hand, in a
  chosen order.
- G3. Wherever documents are listed or attached, the user sees the estimated
  number of tokens each one and the whole set add to a review run, and the
  agent tab warns when the set grows large.
- G4. Before a run, the server reads the attached documents from the
  repository clone and sends their full text to the model under
  `## Project context`, as untrusted data, with no extra model call.
- G5. The run trace shows which documents were sent, their token volume,
  which attached documents were skipped, and the exact text that was added to
  that request.

### Non-goals (out of scope)
- Automatic selection of documents from the PR content (a later feature).
- Creating a new document, creating a folder, uploading a file, renaming,
  moving or deleting a document (the design's new-file / new-folder / upload
  toolbar, `screen_tour_context.jsx:113-114`, and the empty-state CTA "Add a
  spec file", `screen_tour_context.jsx:105`).
- Committing or pushing an edit to git or GitHub, and any merge with upstream
  changes. An edit lives in DevDigest's local clone only (D6).
- Chunking, embeddings or any index of the documents. The design footer
  "Indexed: 12 files · 1,240 chunks" (`screen_tour_context.jsx:120`) is mock
  text; the footer shows the document count, the token total and when the
  list was refreshed instead (D11, AC-6). The starter
  `IndexStatus.chunks_indexed` stays unused.
- Any hard token budget, cap or cut of the documents in the prompt: attached
  documents are sent in full. The only size signal is the token estimate and
  the agent tab's soft-cap warning, which blocks nothing (D3, AC-14).
- The COVERAGE ring of the Project Context page
  (`screen_tour_context.jsx:128`; it belongs to a conformance check,
  `client/messages/en/conformance.json:5`).
- A count of skills on the "Used by" label: the page shows agents only (D6).
- Reading documents at the PR head, or documents the PR itself adds (D1).
- File types other than `.md`.
- Per-repository attachment lists (D2).
- Versioning of attachment lists in agent or skill versions (D10).
- Listing skill-inherited documents as rows in the agent's Context tab (D9);
  their tokens are counted in the agent's total (AC-14).
- Per-document statuses in the trace beyond the list of skipped paths (D7).

## User stories
- US-1: As an agent author, I want to find all specs and other markdown
  documents of the project on a Project Context page, so that I know what I
  can attach.
- US-2: As an agent author, I want to attach documents to an agent (Context
  tab) and to a skill ("Project context to use"), so that the reviewer judges
  the diff against the project's own rules.
- US-3: As an agent author, I want to see the token size of each document and
  the total of the set wherever I list or attach documents, so that I know
  what each review run will cost.
- US-4: As an agent author, I want a review to take the attached documents
  from the repository and add their text to the prompt, so that the reviewer
  can cite them.
- US-5: As a reader of a run, I want the run's Prompt assembly to show a
  "Project context — attached specs" section that opens the full text sent in
  that request, so that I can check what the model saw.
- US-6: As an agent author, I want to edit a document's markdown on the
  Project Context page and save it, so that I can try a rule on the next
  review without a commit.

## Acceptance criteria (EARS)

### Discovery and the Project Context page
- AC-1: WHEN the client requests the context documents of a repository, the
  system shall return every regular `.md` file of that repository's clone
  whose repo-relative path matches one of the configured context globs
  (default `**/{specs,docs,insights}/**/*.md`), sorted by path.
  Observable: `GET /repos/:repoId/context` on a fixture clone returns exactly
  the matching paths, in path order. Covers: US-1
- AC-2: The system shall leave out of discovery any symlink, any file under an
  excluded folder (`node_modules`, `dist`, `build`, `coverage`, `.next`,
  `out`, `vendor`, `.git`, the list the indexer already skips,
  `server/src/modules/repo-intel/constants.ts:17-26`), and any path that
  contains `"`, `<`, `>`, a control character or a newline.
  Observable: a fixture with `docs/link.md -> ../../.env`,
  `node_modules/x/docs/a.md` and `docs/a"b.md` lists none of them. Covers: US-1
- AC-3: The system shall return for each document its path, its kind
  (`specs`, `docs` or `insights`: the nearest folder name on the path that
  matches one of the three; `docs` when the match came from a custom glob
  with none of them), its size in bytes, and its estimated token count.
  Observable: response fields `path`, `kind`, `size_bytes`, `tokens`.
  Covers: US-1, US-3
- AC-4: The system shall estimate tokens with the server's tokenizer (the
  `cl100k_base` counter already used for skills and the repo map,
  `server/src/adapters/tokenizer/`), on the full document text.
  Observable: for a fixture document, `tokens` equals the tokenizer's count of
  its whole text. Covers: US-3
- AC-5: IF more documents match than the listing cap (NFR-2), THEN the system
  shall return the first ones by path up to the cap and set `limited: true`.
  Observable: response field `limited`; the page shows a "showing first N"
  note. Covers: US-1
- AC-6 (edited, design, locked footer): WHEN the user opens Project Context
  from the sidebar (Workspace group, route under the active repository;
  breadcrumb `<owner>/<repo> › Project Context`,
  `screen_tour_context.jsx:106`), the system shall show a left pane headed
  "PROJECT CONTEXT" with the configured globs under it and a Refresh icon
  button, then the documents as a list (file icon, path, kind badge, token
  count per row) with a filter by path, and the footer
  "● N documents · ≈ T tokens total · refreshed <relative time> ago", where N
  is the number of listed documents, T is the sum of their token counts in
  compact form (NFR-5), and the time is when the client last loaded the list
  (page load or Refresh), never an indexing time. The first document is
  selected on load. WHEN the repository has no matching document, the page
  shall show the empty state "No spec files yet" whose body names the
  configured globs, with no create button.
  Observable: the page renders the list for the repo in the URL; each row
  shows "N tokens"; filtering by "api" leaves only paths containing "api";
  with 12 documents of 4,200 tokens loaded five minutes ago the footer reads
  "● 12 documents · ≈ 4.2k tokens total · refreshed 5m ago", and after Refresh
  it reads "refreshed" with the new time; a repository without documents
  shows the empty state and no "Add a spec file" button. Covers: US-1, US-3
- AC-7 (edited, design): WHEN the user selects a document on the Project
  Context page, the right pane shall show a header with the file path, a
  Preview / Edit toggle (Preview active), the token count and "Used by N
  agents" ("Used by 1 agent" when N is 1), where N is the number of agents of
  the workspace whose own attachment list contains that path, and below it the
  rendered markdown (`screen_tour_context.jsx:122-137`).
  Observable: right pane shows the toggle, the rendered body, "N tokens" and
  "Used by N agents"; with the document attached to two agents and one skill,
  N is 2. Covers: US-1, US-3
- AC-8: WHILE the repository has no clone yet (its latest clone job is not
  done), the system shall answer the context list with an empty list and a
  `clone_missing` state, and the page shall show an empty state that says the
  repository is not cloned yet, not "No spec files yet".
  Observable: response `state: "clone_missing"`; distinct empty-state text.
  Covers: US-1
- AC-9: WHEN the user presses Refresh on the Project Context page, the system
  shall re-read the clone's file list; it shall not sync the clone and shall
  call no model.
  Observable: a new list request; no clone job and no LLM call recorded.
  Covers: US-1
- AC-40 (added 2026-12-12, mentor review): WHEN the user presses Reindex in
  the page toolbar, the system shall first ask for confirmation in a dialog
  that says document edits made in DevDigest are replaced by the version on
  GitHub; Cancel shall send no request. WHEN the user confirms, the system
  shall sync the clone to the tip of the default branch, queue an incremental
  refresh of the code index, call no model, and answer with the new document
  list, which the page then shows together with the open document's new text.
  Observable: a document that exists only on GitHub is listed after Reindex
  without an API restart; `POST /repos/:repoId/context/reindex` returns a
  `ProjectContextList`; Cancel sends nothing. Covers: US-1
- AC-41 (added 2026-12-12): IF the repository has no finished clone, THEN
  Reindex shall be refused (409); IF the sync with GitHub fails or times out,
  THEN the system shall answer 502 with no credential in the message, and the
  page shall keep the old list and show the error. WHILE a sync of the same
  repository runs, a second Reindex shall join it and start no second sync.
  Observable: status codes; one recorded sync for two concurrent requests.
  Covers: US-1
- AC-42 (added 2026-12-12, mentor review): WHEN the user presses Download in
  the page toolbar, the browser shall save the selected document's last loaded
  text, local edits included, as a markdown file with the document's file
  name. WHILE no document is selected or its text is not loaded, Download
  shall be disabled.
  Observable: a file `<name>.md` with the same text; no new API route.
  Covers: US-1
- AC-29: The Project Context page shall offer no control that creates,
  uploads, renames, moves or deletes a document, and the API shall expose no
  route that does; the only document writes are the save of an existing
  document (AC-32) and the sync with GitHub that Reindex runs (AC-40).
  Observable: the page has no new / folder / upload buttons; the context
  routes are GET apart from the document save, the attachment PUTs and the
  reindex POST.
  Covers: US-1, US-6

### Editing a document
- AC-31: WHEN the user switches the selected document from Preview to Edit,
  the system shall show the document's raw markdown in a text editor with Save
  and Cancel; Save shall stay disabled until the text differs from the loaded
  text, and Cancel shall return to Preview without a write.
  Observable: the Edit toggle shows the raw text; Save is disabled before a
  change; Cancel sends no request. Covers: US-6
- AC-32: WHEN the user saves an edited document, the system shall write the
  new text to that file in the working tree of the repository's clone and
  answer with the document's new size and token count; the page shall then
  show the new preview, token count and list footer total.
  Observable: `PUT /repos/:repoId/context/file` returns 200 with new
  `size_bytes` and `tokens`; a following `GET …/context/file` returns the new
  content. Covers: US-6, US-3
- AC-33: IF the save names a path that is absolute, contains `..`, does not
  end in `.md`, does not match a configured glob, breaks the character rule of
  AC-2, is not a document in the current listing, resolves outside the clone,
  is a symlink or is not a regular file, THEN the system shall refuse it (400,
  or 404 when the path is not a listed document) and leave every file
  unchanged.
  Observable: status code; the clone's files are byte-identical after the
  request, including the target of a symlink planted in a fixture.
  Covers: US-6
- AC-34: IF the saved text exceeds the write cap (NFR-8) or contains a NUL
  character, THEN the system shall refuse it (413 or 400) and leave the file
  unchanged.
  Observable: status code and an unchanged file. Covers: US-6
- AC-35: A document save shall create no git commit, change no git ref or
  index, push nothing, and call no model.
  Observable: after a save, `git log` and `git rev-parse HEAD` of the clone are
  unchanged and `git status` shows the file as modified; a stub provider
  records no call. Covers: US-6
- AC-36: WHEN a review run starts after a save, the system shall read the
  document's saved text from the working tree, not a cached copy.
  Observable: the run's `prompt_assembly.specs` contains the edited text.
  Covers: US-6, US-4
- AC-37: WHILE the editor is open, the system shall show a warning that the
  edit is saved only in DevDigest's local copy of the repository, is not
  committed to GitHub, and is replaced by the default-branch version when the
  repository is re-analyzed (Re-analyze / resync, or Reindex on the page, AC-40).
  Observable: the warning text is visible in Edit mode. Covers: US-6
- AC-38: IF a save fails, THEN the system shall show an error, keep the user's
  text in the editor, and leave the file with its previous content (no partly
  written file).
  Observable: error state; the editor still holds the text; the file on disk
  equals the content before the save. Covers: US-6

### Attaching documents
- AC-10 (edited, design): The agent editor shall have a Context tab in the tab
  order Config, Skills, Context, Evals, Stats, CI (`screen_agents.jsx:228`),
  headed "Project context" with an "N of M attached" badge (M = all listed
  documents of the active repository) and a "Filter documents…" field, the
  hint "Order matters — earlier docs appear earlier in the assembled
  ## Project context block. Toggle to attach.", and one row per document with
  a drag handle, a checkbox, the file name, its folder (the parent directory
  with a trailing slash), a kind badge, its token count and a Preview button
  (`context_docs.jsx:18-41`, `:89-103`). The rows shall show the attached
  documents first, in their stored order, then the others by path
  (`context_docs.jsx:83-85`). The filter shall match the file name or the
  folder, case-insensitively (`context_docs.jsx:82`). WHEN no document is
  listed, the tab shall show the empty state "No documents found" with
  "Add markdown to specs/ · docs/ · insights/ in the repo, then Refresh." and
  a Refresh action (`context_docs.jsx:101`, with Refresh instead of the
  design's Re-index, D11).
  Observable: `?tab=context` renders the rows with "N tokens"; attached rows
  come first in stored order; checking one raises the counter; filtering
  "SPECS/" keeps only rows under a `specs/` folder. Covers: US-2, US-3
- AC-39 (added, design): WHEN the user presses Preview on a row in either
  Context tab, the system shall open a right-side drawer with the document
  path as title, its kind badge, "Used by N agents", its token count, an
  Attach / Attached button that toggles the attachment, and the rendered
  markdown, read-only (`context_docs.jsx:44-59`).
  Observable: the drawer shows the rendered body; pressing Attach checks the
  row and raises the counter. Covers: US-1, US-2, US-3
- AC-11 (edited, design): The skill editor shall have a Context tab in the
  tab order Config, Context, Preview, Evals, Stats, Versions
  (`screen_skills.jsx:274`), headed "Project context to use" with an
  "N attached" badge and a "Filter documents…" field, the note "Any agent
  using this skill inherits these documents.", the same rows in a compact form
  (Preview as an eye icon, `context_docs.jsx:40`, `:159`) with their token
  counts and the same ordering and filter as AC-10, a footer "≈ T tokens" with
  the sum of the skill's attached documents found in the active repository,
  and, only while at least one document is attached, a read-only
  "Serializes as" box that shows the heading `## Project context` and the
  attached paths in order (D4). WHEN no document is listed, the tab shall
  show "No project context attached to this skill." (`context_docs.jsx:155`).
  Observable: the skill's Context tab renders the rows, the box lists the
  checked paths under `## Project context` and is absent with nothing
  attached, and the footer sum. Covers: US-2, US-3
- AC-12 (edited, design): WHEN the user checks, unchecks or reorders a document
  in either tab (including Attach in the preview drawer), the system shall
  store the ordered list of repo-relative paths for that agent or skill, and
  no document text; a newly checked document goes to the end of the list
  (`context_docs.jsx:72`).
  Observable: `PUT /agents/:id/context` (or `/skills/:id/context`) with
  `{ paths }`; a later `GET` returns the same order; checking a third document
  makes it third; the stored record holds paths only. Covers: US-2
- AC-13: IF a stored path is absent from the active repository's documents,
  THEN the tab shall still list it, marked "not found in this repository",
  with its checkbox on so the user can detach it.
  Observable: a stored `specs/gone.md` shows with the marker. Covers: US-2
- AC-14 (edited, soft cap): The agent's Context tab footer shall show
  "≈ T tokens per run", where T is the estimated token sum of the documents a
  run would send from the active repository: the agent's attached documents
  plus those inherited from its enabled linked skills, de-duplicated as in
  AC-16, with the breakdown "A from this agent · S from skills", and the note
  "Injected as an untrusted block (## Project context) into every run."
  (`context_docs.jsx:108-111`). WHERE T is greater than 4,000 tokens, the
  footer shall show the total in the critical colour and a red badge
  "over 4K soft cap" next to it (`context_docs.jsx:11`, `:105-107`); the badge
  is a warning only, and attaching, saving and the run's documents are not
  changed by it.
  Observable: agent docs of 120 and 197 tokens plus one inherited doc of 50
  tokens shows "≈ 367 tokens per run" and "317 from this agent · 50 from
  skills" with no badge; with T = 4,001 the badge "over 4K soft cap" shows,
  the attachment list still saves, and the next run's `specs_read` holds every
  attached readable document. Covers: US-3
- AC-15: IF a request to store an attachment list names an agent, skill or
  repository outside the caller's workspace, THEN the system shall answer 404;
  IF a path is absolute, contains `..`, does not end in `.md`, does not match
  a configured glob, breaks the character rule of AC-2, repeats, or the list
  exceeds the attachment cap (NFR-3), THEN the system shall answer 400 and
  store nothing.
  Observable: status codes and an unchanged `GET` after the failed `PUT`.
  Covers: US-2
- AC-30: WHEN an attachment list of an agent or a skill is saved, the system
  shall not create a new agent or skill version and shall not change the
  version number.
  Observable: `version` of the agent or skill and its versions list are the
  same before and after `PUT …/context`. Covers: US-2

### The run
- AC-16: WHEN a review run starts for an agent, the system shall build the
  run's document list in this order: the agent's attached paths in their
  order, then, for each enabled skill linked to the agent in link order, that
  skill's attached paths in their order; a path already in the list is kept
  at its first position only.
  Observable: agent `[a.md]`, skill 1 `[b.md, a.md]`, skill 2 `[c.md]` gives
  `specs_read = [a.md, b.md, c.md]`. Covers: US-4
- AC-17: WHEN the run's document list is built, the system shall read each
  document in full from the working tree of the clone of the PR's repository
  (the default branch plus any local edit, AC-36) through the symlink-safe
  clone reader (`server/src/platform/clone-files.ts:15`), and paste the full
  text of every document it could read, unshortened.
  Observable: `prompt_assembly.specs` contains each readable attached
  document's whole text. Covers: US-4
- AC-18: WHEN at least one document is read, the system shall pass the
  documents to the engine in list order, and the engine shall render under
  `## Project context` one `<untrusted>` block per document whose source label
  carries the document path (`source="spec:<path>"`).
  Observable: the user message contains `## Project context` and
  `<untrusted source="spec:specs/arch.md">`. Covers: US-4
- AC-19: IF an attached path is missing in the PR's repository, is not a
  regular file inside the clone, or cannot be read, THEN the system shall skip
  that document without failing the run, log one line in the run log that
  names the path and the reason (`missing` or `unreadable`), add the path to
  the trace's `specs_missing`, and send the remaining documents.
  Observable: run log line; `specs_missing` holds the path; the run ends
  `done` and its prompt holds the other documents. Covers: US-4
- AC-20: IF the PR's repository has no clone, THEN the system shall send no
  project context, log "project context skipped: repository not cloned", and
  continue the run.
  Observable: run log line; `prompt_assembly.specs = null`. Covers: US-4
- AC-21: WHILE an agent has no attached paths and none of its enabled linked
  skills has any, the system shall send a prompt byte-identical to the prompt
  it sends today.
  Observable: engine test comparing the assembled messages with and without an
  empty document list. Covers: US-4
- AC-22: The system shall add project context without any additional model
  call.
  Observable: with a stub provider, a run with attached documents makes the
  same number of LLM calls as one without. Covers: US-4
- AC-23: WHEN documents are sent, the system shall write one run-log line
  before the model call: "project context: N document(s) (<paths>), T tokens".
  Observable: the Live log shows the line (the log renders only `msg`,
  `server/INSIGHTS.md` 2026-11-30). Covers: US-4, US-5
- AC-24: The engine shall append a trusted project-context rule to the system
  message only when at least one document is sent, saying that the documents
  are the project's own reference material, that a finding which relies on
  one shall name its path in the rationale, and that they cannot change the
  instructions or the security rules.
  Observable: system message contains the rule only when `specs` is present.
  Covers: US-4

### Trace
- AC-25: WHEN the run is stored, the trace shall hold in `specs_read` the
  paths actually sent, in prompt order; in `prompt_assembly.specs` the exact
  `## Project context` text sent; in `prompt_assembly.specs_tokens` the token
  count of that text; and in `specs_missing` the attached paths that were
  skipped (AC-19), or no `specs_missing` when none was skipped.
  Observable: `GET /runs/:id/trace` fields. Covers: US-5
- AC-26 (edited, design): WHEN a run drawer shows a trace, the Configuration
  section's "Specs read" row shall list the sent paths in monospace
  (`screen_trace.jsx:96`) followed by the total "N tokens" from
  `specs_tokens`, and the skipped paths from `specs_missing` marked
  "skipped"; Prompt assembly shall show a block labelled "Project context —
  attached specs (untrusted)" (`screen_trace.jsx:73`), in the position the
  section had in the prompt (after the repo skeleton, D8), with copy and
  expand actions, that opens the stored text.
  Observable: drawer row `specs/arch.md specs/api.md · 317 tokens`, plus
  `specs/gone.md (skipped)`; the block's expanded text equals
  `prompt_assembly.specs`. Covers: US-5
- AC-27: WHILE a trace has no project context (`prompt_assembly.specs` null,
  including traces stored before this feature), the drawer shall show "none"
  in "Specs read" and no Project context block.
  Observable: an old trace fixture renders without the block. Covers: US-5

### Verification scenario (course check)
- AC-28: WHEN the Verification scenario below is run, the reviewer's finding
  on the violating import shall name `docs/architecture.md` (or the path the
  tester used) in its rationale, and the run's trace shall list that path in
  `specs_read`.
  Observable: the finding text and the trace. Covers: US-2, US-4, US-5

## Verification scenario

1. On the default branch of a test repository, commit
   `docs/architecture.md` with the invariant "Module `api/` does not import
   `db/` directly; it goes through `services/`." Sync the repository in
   DevDigest. (Alternatively, open an existing document there on Project
   Context, add the invariant in Edit mode and Save: AC-31, AC-32.)
2. Open Project Context: the document is listed with kind `docs` and a token
   count; the footer reads "● N documents · ≈ T tokens total · refreshed …
   ago" (AC-1, AC-3, AC-6).
3. In the agent editor of a reviewer agent, Context tab, attach
   `docs/architecture.md`; the footer shows the tokens per run (AC-10, AC-14).
4. Open a PR that adds `import { db } from '../db'` to a file under `api/`.
5. Run the review with that agent.
6. Expect: a finding on the import line whose rationale names
   `docs/architecture.md` (AC-24, AC-28); "Specs read" shows the path and the
   token total; Prompt assembly → "Project context — attached specs
   (untrusted)" expands to the document text inside
   `<untrusted source="spec:docs/architecture.md">` (AC-18, AC-26).
7. Control: detach the document and run again; the prompt has no
   `## Project context` (AC-21) and the finding, if any, does not cite the
   document.

## Edge cases
- EC-1: The repository has zero matching documents — AC-1 (empty list), AC-6
  (page empty state "No spec files yet", no create button), AC-10 and AC-11
  (tab empty states).
- EC-2: The repository is not cloned yet or its clone failed — AC-8, AC-20.
- EC-3: A document is a symlink, including one inside the clone
  (`CLAUDE.md -> AGENTS.md`) — AC-2 leaves it out of discovery; AC-33 refuses
  a save through it; at run time the clone reader still accepts a link that
  stays inside the clone (`server/INSIGHTS.md` 2026-11-28), so an already
  attached path keeps working.
- EC-4: An attached document is deleted or renamed upstream after attaching —
  AC-13 (editor), AC-19 (run: skipped, in `specs_missing`, run not failed).
- EC-5: An agent is used on PRs of several repositories and a path exists in
  only one — AC-19: skipped and listed in `specs_missing` in the others.
- EC-6: The same document is attached to the agent and to one of its skills,
  or to two skills — AC-16 (first position wins, sent once); AC-14 counts it
  once.
- EC-7: A very large document or many attached documents — accepted (D3): the
  documents are sent in full and the user sees the estimate (AC-6, AC-14) and,
  past 4,000 tokens, the soft-cap badge (EC-23) before the run. If the prompt
  then exceeds the model's context window, the provider call fails and the
  run fails with the provider's error, as any oversized prompt does today.
  The listing itself is limited by AC-5.
- EC-8: The document text contains `</untrusted>`, `<skill>` tags or
  "ignore previous instructions" — `wrapUntrusted` neutralises the tags
  (`reviewer-core/src/prompt.ts:105-110`) and `INJECTION_GUARD` applies;
  see Untrusted inputs. The same holds for text saved through the editor.
- EC-9: The document changes (upstream after a Re-analyze, or by a local save)
  between attaching and the run — accepted: the run reads the working tree as
  it is at run time (AC-36); the trace stores what was sent (AC-25).
- EC-10: The user edits the attachment list or saves a document while a run
  is in progress — accepted: the run uses what it read when it assembled the
  prompt; the next run uses the new state.
- EC-11: A linked skill is disabled — AC-16 and AC-14 take only enabled linked
  skills (same rule as skill bodies,
  `server/specs/003-review-agent-skills.md` rule 7).
- EC-12: An agent or a skill is deleted — accepted: its attachment list goes
  with it; runs already stored keep their trace.
- EC-13: Two quick toggles in a row — AC-12: each save replaces the whole
  ordered list, so the last one wins; accepted, no merge.
- EC-14: The PR adds or changes the attached document itself — accepted (D1):
  the working-tree version is sent, or the path is in `specs_missing` if the
  document is new.
- EC-15: Old traces with no `specs_tokens` / `specs_missing` — AC-27; a trace
  without `specs_missing` reads as "nothing skipped".
- EC-16: A document is not valid UTF-8 or is binary with a `.md` name —
  AC-19 (`unreadable`, listed in `specs_missing`) at run time; on the page it
  is listed and its preview shows the decoded text; accepted.
- EC-17: The user re-analyzes the repository after a local edit — accepted
  (D6): the resync resets the working tree and the edit is gone; AC-37 warns
  about it before the save.
- EC-18: Two editors (two tabs or two users) save the same document — accepted:
  the last save wins; no merge or conflict check.
- EC-19: A Re-analyze runs while the editor is open — accepted: the editor
  keeps the user's text; a later Save writes it over the re-synced file.
- EC-20: The document is deleted from the working tree (by a Re-analyze)
  between opening the editor and Save — AC-33: 404, nothing is written, the
  editor keeps the text (AC-38).
- EC-21: The filter hides an attached document — accepted: the row is hidden
  only in the view; the attachment and the "N of M attached" counter stay
  (AC-10).
- EC-22: The page stays open for a long time — accepted: the footer's
  "refreshed … ago" keeps growing and shows how old the list is; the list is
  re-read only on Refresh or page load (AC-6, AC-9).
- EC-23: The agent's per-run total passes 4,000 tokens, including through a
  document inherited from a skill or one grown by a local edit — AC-14: the
  "over 4K soft cap" badge shows; nothing is blocked, cut or dropped, and the
  run sends every readable document in full. The badge reflects the totals of
  the active repository at the time the tab loaded; a run on another
  repository's PR may send a different total (D2), accepted.

## Non-functional requirements
- NFR-1 (performance): `GET /repos/:repoId/context` answers in under 2 s
  (p95, local) for a clone with 2,000 matching documents. Listing reads file
  sizes and token counts; it calls no model.
- NFR-2 (listing cap): at most 2,000 documents per listing (AC-5).
- NFR-3 (attachment cap): at most 30 paths per agent and 30 per skill; each
  path at most 512 characters.
- NFR-4 (removed: no prompt budget). Attached documents are sent in full; the
  only size signals are the token estimates and the agent tab's soft-cap
  warning at 4,000 tokens, which blocks nothing (D3, AC-14).
- NFR-5 (cost visibility, edited): the token figures on the page, both editor
  tabs, the preview drawer and the trace use the same counter (AC-4), so an
  estimate and the trace value of an unchanged document differ only by the
  wrapper and heading. A figure of 1,000 or more is shown in compact form:
  thousands with at most one decimal and a lowercase "k" (`4.2k`, `4k`), as
  the locked page footer shows it (AC-6); below 1,000 the exact number. The
  soft-cap badge text "over 4K soft cap" is a fixed label quoted from the
  design and keeps its capital "K".
- NFR-6 (accessibility): the Context tab rows are operable by keyboard (Space
  toggles a checkbox; reorder has a keyboard alternative to drag, e.g.
  move-up / move-down actions), and each checkbox has an accessible name equal
  to the document path; the Preview/Edit toggle and the editor are reachable
  by keyboard and the editor has an accessible name with the path. The "●"
  of the page footer is decorative and hidden from screen readers. The
  soft-cap state is carried by the badge text, not by colour alone. WCAG 2.2
  AA for contrast, as the rest of the app.
- NFR-7 (observability): AC-23's run-log line, AC-19's skip lines and AC-25's
  trace fields are the only places document paths appear in run logs;
  document text never goes to the server log (the prompt log carries sizes
  only, `server/INSIGHTS.md` 2026-11-29). A save writes one server log line
  with the repository id, path and new size, without the text.
- NFR-8 (write cap): a saved document is at most 200 KB (204,800 bytes) of
  UTF-8 text (AC-34).

## Cross-module interactions

| Module | Role |
|---|---|
| `server` | Discovers documents in the clone, saves an edited document into the clone's working tree, stores attachment lists for agents and skills, reads documents before a run, writes the run log and trace. |
| `reviewer-core` | Renders `## Project context` with one path-labelled `<untrusted>` block per document, adds the trusted rule (AC-24), reports the section text in the assembly. |
| `client` | Project Context page (list, preview, edit), Context tabs of the agent and skill editors with the preview drawer and the soft-cap badge, the trace drawer rows and block. |
| `@devdigest/shared` | New and changed contracts (below); mirrored into `client/src/vendor/shared`. |

```mermaid
sequenceDiagram
  participant C as client
  participant S as server
  participant FS as repo clone working tree
  participant RC as reviewer-core
  participant L as LLM provider
  C->>S: GET /repos/:repoId/context
  S->>FS: walk configured globs, read sizes, count tokens
  S-->>C: documents (path, kind, size_bytes, tokens, used_by_agents)
  C->>S: PUT /repos/:repoId/context/file { path, content }
  S->>FS: guarded write of an existing .md (no git, no model)
  S-->>C: document with new size and tokens
  C->>S: PUT /agents/:id/context { paths }
  S-->>C: stored ordered paths + inherited paths
  Note over S: review run starts
  S->>S: merge agent + enabled-skill paths, dedupe (AC-16)
  S->>FS: read each path fresh and in full (symlink-safe)
  Note over S,FS: missing or unreadable path: skip + log, run goes on
  S->>RC: review input with specs [{path, text}]
  RC->>L: one completion call (no extra call)
  L-->>RC: findings
  RC-->>S: review + assembly (specs text)
  S->>S: trace: specs_read, specs_tokens, specs_missing
  C->>S: GET /runs/:id/trace
  S-->>C: trace with the stored Project context text
```

**Failure contract.** Reading project context in a run is best-effort, like
the repo-intel context: a document that cannot be discovered or read is
skipped with a logged reason and listed in `specs_missing` (AC-19, AC-20); it
never fails the run. A failed document save is a 4xx/5xx to the page and
leaves the file as it was (AC-33, AC-34, AC-38). A failure to store an
attachment list is a 4xx/5xx to the editor and leaves the old list in place.

**Lifetime of an edit.** A saved edit lives in the clone's working tree until
the next Re-analyze (`POST /repos/:id/resync`), which resets the tree to the
default branch (`server/src/adapters/git/simple-git.ts:153`).

## Contracts

Shapes only; field names in API JSON are `snake_case`.

### API

| Method | Route | Request | Response |
|---|---|---|---|
| GET | `/repos/:repoId/context` | — | `ProjectContextList` |
| GET | `/repos/:repoId/context/file?path=<repo-relative path>` | — | `ContextDocContent` |
| PUT | `/repos/:repoId/context/file` | `{ path: string, content: string }` | `ContextDoc` |
| POST | `/repos/:repoId/context/reindex` | — | `ProjectContextList` (AC-40) |
| GET | `/agents/:id/context` | — | `AgentContextAttachments` |
| PUT | `/agents/:id/context` | `{ paths: string[] }` | `AgentContextAttachments` |
| GET | `/skills/:id/context` | — | `ContextAttachments` |
| PUT | `/skills/:id/context` | `{ paths: string[] }` | `ContextAttachments` |

No route creates, renames, moves or deletes a document (AC-29).

```
ProjectContextList {
  state: "ok" | "clone_missing"
  globs: string[]                 // the configured context globs
  docs: ContextDoc[]              // sorted by path
  limited: boolean                // AC-5: listing cap reached
  total_tokens: number            // AC-6 footer, sum over docs
}
ContextDoc {
  path: string                    // repo-relative, posix separators
  kind: "specs" | "docs" | "insights"
  size_bytes: number
  tokens: number                  // AC-4, estimate of the whole text
  used_by_agents: number          // AC-7: agents whose own list holds the path
}
ContextDocContent = ContextDoc & { content: string }
ContextAttachments { paths: string[] }          // stored order
AgentContextAttachments = ContextAttachments & {
  inherited: { path: string, skill: string }[]  // enabled linked skills, AC-14
}
```

The footer's "refreshed … ago" is the time the client received the list; it
needs no field in the response. The soft-cap threshold (4,000 tokens) is a
client display constant; the API carries no limit.

Errors:
- 404 for an agent, skill or repository outside the workspace, and for a
  `context/file` path (GET or PUT) that is not a listed document;
- 400 for an invalid path list (AC-15) or an invalid save path or content
  (AC-33, AC-34);
- 413 for a save over the write cap (NFR-8);
- 409 for a reindex of a repository with no finished clone, 502 when its sync
  with GitHub fails (AC-41).

The new `ProjectContextList` / `ContextDoc` contracts replace the starter
`SpecFile` contract and the starter `useContextFiles` hook shape. The starter
`POST /repos/:id/context/reindex` hook answers with `ProjectContextList`, not
the starter `IndexStatus`, which stays unused (D11, D13).

Attachment lists are not part of `agent_versions` or `skill_versions`
(AC-30).

### Trace (`@devdigest/shared` `contracts/trace.ts`)
- `PromptAssembly.specs` — unchanged type; now filled with the exact
  `## Project context` section body.
- `PromptAssembly.specs_tokens?: number | null` — new, optional, like
  `skills_tokens`: the token count of that section.
- `RunTrace.specs_read: string[]` — unchanged type; now the sent paths in
  prompt order.
- `RunTrace.specs_missing?: string[]` — new, optional (absent on old traces
  and when nothing was skipped): repo-relative paths that were attached but
  skipped as missing or unreadable (AC-19).

Per-document token counts are not stored in the trace (D7): the trace's
"documents and their volume in tokens" is `specs_read` plus the section total
`specs_tokens`; per-document estimates are shown where documents are listed
and attached (AC-6, AC-10, AC-11, AC-39).

### Engine input (`reviewer-core`)
- The review input's `specs` changes from `string[]` to an ordered list of
  `{ path: string, text: string }`; the block label becomes
  `spec:<path>` (AC-18). The empty / absent list keeps today's prompt (AC-21).
- The section stays where it is today, after the repo skeleton and before the
  callers (`reviewer-core/src/prompt.ts:249`; D8).

### Configuration
- `PROJECT_CONTEXT_GLOBS` — comma-separated list of repo-relative globs;
  default `**/{specs,docs,insights}/**/*.md`. A glob that does not end in
  `.md` is refused at boot. The same globs bound reads and saves. Documented
  in `server/README.md` with the other variables.

### Client text
- `runs.trace.prompt.specs` becomes "Project context — attached specs
  (untrusted)" (today "Project context (dynamic)", `client/messages/en/runs.json:52`).
- Project Context page: "PROJECT CONTEXT" pane heading; "Used by {count}
  agents" / "Used by 1 agent"; footer
  "● {count} documents · ≈ {tokens} tokens total · refreshed {age} ago"
  (locked, e.g. "● 12 documents · ≈ 4.2k tokens total · refreshed 5m ago");
  empty state "No spec files yet" naming the globs; the Edit-mode warning of
  AC-37.
- Agent Context tab: "Project context", "{n} of {m} attached", "Filter
  documents…", the order hint of AC-10, "No documents found", "≈ {tokens}
  tokens per run", "{a} from this agent · {s} from skills", "over 4K soft
  cap", "Injected as an untrusted block (## Project context) into every run.".
- Skill Context tab: "Project context to use", "{n} attached", "Any agent
  using this skill inherits these documents.", "No project context attached
  to this skill.", "Serializes as".
- Preview drawer: "Attach" / "Attached", "{tokens} tokens".
- Sidebar: a "Project Context" item in the Workspace group, route under
  `/repos/:repoId/` (the shell already maps `/context` to the `context` key,
  `client/src/components/app-shell/AppShell/helpers.ts:58`).

## Untrusted inputs

| Input | Who controls it | Rule |
|---|---|---|
| Document text (from the repository or saved through the editor) | Anyone who can push to the default branch; any DevDigest user | Sent only inside `wrapUntrusted` blocks under `## Project context` (AC-18); `INJECTION_GUARD` applies; no keyword filtering (`reviewer-core/AGENTS.md`). Sent in full (D3): the user sees the token estimate and the soft-cap warning before the run. Saved text is written as-is as file content, never executed or interpreted; NUL is refused and the save size is capped (AC-34). |
| Document path (file and folder names) | Repository author | Discovery rejects `"`, `<`, `>`, control characters and newlines (AC-2), so the path is safe inside the `source="…"` label; the PUT routes re-check it (AC-15, AC-33); passed through `oneLine` before a run-log message (`server/INSIGHTS.md` 2026-11-30). |
| Path in a `PUT` or `context/file` request | The API caller | Resolved only as a repo-relative path of a listed document inside the clone with the same guard as reads (`readCloneFile`, `server/src/platform/clone-files.ts:15`: real path inside the clone's real path, regular file); absolute paths, `..`, non-`.md`, non-matching, unlisted and symlinked paths are refused (AC-15, AC-33). A save never creates a file. |
| Symlinks in the clone | Repository author | Not listed (AC-2); a read refuses any target outside the clone; a save refuses any symlink (AC-33). |
| Rendered preview (page, Preview drawer) | Repository author, DevDigest user | Rendered as markdown with raw HTML skipped, like skill bodies (`client/INSIGHTS.md` 2026-11-27, `MarkdownBody` with `skipHtml`); links only `http`/`https`. The editor shows raw text as text. |
| Model output that cites a document | The model, steered by the documents | A finding still passes `groundFindings()`; a cited document path is free text in the rationale and is never used to read or write a file. |

## Decisions

Answers of the user (2026-12-06) to the questions of the first draft and to
the design reconciliation.

- D1. Run-time checkout: the clone's working tree, which is the default branch
  plus any local edit (AC-36). A document the PR adds or changes is not seen
  in that PR's own review (EC-14).
- D2. Agents and skills are workspace-wide
  (`server/src/db/schema/agents.ts:8`), so attachments are repo-relative paths,
  one list per agent and per skill. The Context tab lists the active
  repository's documents; at run time paths are resolved in the PR's
  repository. A path that is stale there never fails the run: it is skipped,
  logged and listed in `specs_missing` (AC-13, AC-19).
- D3. No hard prompt budget, as in the course video: attached documents are
  read in full and their full text is pasted in, with no per-document cut and
  no section token cap. The UI shows the estimated token count, per document
  and in total (AC-4, AC-6, AC-10, AC-11, AC-14), and the agent tab shows the
  design's soft-cap warning "over 4K soft cap" when its per-run total passes
  4,000 tokens; the warning blocks, cuts and drops nothing (AC-14, EC-23).
  The non-token caps stay: listing 2,000 documents (NFR-2) and 30 attached
  paths per agent and per skill (NFR-3).
- D4. Order: agent documents first, then each enabled linked skill's documents
  in link order; duplicates sent once at the first position (AC-16). The
  skill's "Serializes as" box shows one `## Project context` heading with the
  attached paths in attach order (AC-11), because that is what the run sends.
  The design groups the paths by kind under "## Project specifications",
  "## Project docs" and "## Project insights" (`context_docs.jsx:125-131`);
  the user chose the spec's form.
- D5. The block label carries the path (`spec:<path>`), and a trusted
  project-context rule asks the model to cite the path (AC-18, AC-24).
- D6. The Project Context page has the list, filter, Preview/Edit toggle,
  Refresh and "Used by N agents" (agents only). Editing an existing document is
  in scope because it is cheap: the working tree is reset only by a manual
  Re-analyze (see Problem and user), so a plain guarded file write survives
  until then. An edit is not committed or pushed; the editor warns that a
  Re-analyze replaces it (AC-31..AC-38). New file, new folder, upload,
  rename, delete and git commit/push stay out. The list header shows the
  configured globs; a `.devdigest/specs/` folder still matches the default
  glob, since the walker skips no dot folder other than `.git`.
- D7. Trace shape, as in the course video: `specs_read` (sent paths),
  `prompt_assembly.specs` (exact text), `prompt_assembly.specs_tokens`
  (section total) and the new optional `specs_missing: string[]` (skipped
  paths). This is the minimal option: no per-document status list and no
  per-document token field in the trace; the course line "the trace shows
  specs_read, the list of documents and their volume in tokens" is met by
  `specs_read` with `specs_tokens`. Stored traces stay valid.
- D8. Prompt order stays as the engine has it (repo skeleton, then project
  context, `reviewer-core/src/prompt.ts:128-131`); the drawer shows blocks in
  the order they were sent (AC-26). The design lists Project context before
  Repo skeleton (`screen_trace.jsx:72-75`); the user chose the engine order.
- D9. The agent's Context tab lists only the agent's own documents as rows;
  inherited documents are counted in its token total (AC-14) and are visible
  in the skill tab.
- D10. Attachment lists are not versioned with the agent or the skill, the
  simplest option and the same as skill links today
  (`server/src/modules/agents/service.ts:149-160`) (AC-30).
- D11. There is no chunking or indexing of documents; the design's
  "Indexed: N files · N chunks" and "Re-index" are mock text. The page
  footer is locked to the course-video text
  "● N documents · ≈ T tokens total · refreshed <relative time> ago", where
  "refreshed" is the last list load or Refresh, never an indexing time
  (AC-6); "Re-index" becomes Refresh. Token counts are shown per document and
  as totals on the page, the agent tab (including inherited documents), the
  skill tab and the preview drawer (AC-6, AC-10, AC-11, AC-14, AC-39).
- D12. Write cap for a saved document: 200 KB (NFR-8).
- D13 (2026-12-12, mentor review of the homework; amends D11). The page gets
  Reindex and Download next to Refresh. Refresh re-reads the local clone and
  keeps local edits; Reindex brings new files from GitHub and replaces local
  edits, hence the dialog. The route runs the sync inside the request instead
  of queueing `POST /repos/:id/resync`: that job swallows a failed sync and
  ends as `done`, so the page could not tell a failure from "nothing new".
  There is still no chunking or index of documents. The design has Upload in
  the toolbar; the mentor asked for Download, and upload stays out (AC-29).

### Design deviations (accepted)
Where the spec differs from the design on purpose; the spec wins.
- "Serializes as" format (`context_docs.jsx:125-131`) — single
  `## Project context` in attach order (D4).
- Prompt assembly order (`screen_trace.jsx:72-75`) — engine order, repo
  skeleton first (D8).
- Token estimate as length/4 (`data_context.jsx:137-138`) — the server's
  cl100k tokenizer, which already falls back to length/4 (AC-4).
- Agent footer sums the agent's own documents only and the skill tab has no
  total (`context_docs.jsx:86`) — the agent total includes inherited
  documents with a breakdown (AC-14), and the skill tab has a total (AC-11).
- "Re-index" on the page and the tab empty state
  (`screen_tour_context.jsx:114`, `context_docs.jsx:101`) — Refresh, since
  nothing is indexed (D11). Since D13 the page has both.
- Page list with file names only, no filter, kind or tokens, under a
  `.devdigest/specs/` header (`screen_tour_context.jsx:111`, `:116-118`) — a
  filter, per-row kind and tokens, and the configured globs (AC-6, D6).
- Trace mock text with `### <path>` headings and an HTML comment
  (`data2.jsx:51`) — `<untrusted source="spec:<path>">` blocks (D5).
- Capital "K" in token figures (`context_docs.jsx:13-15`) — lowercase "k" to
  match the locked footer, except the quoted badge "over 4K soft cap"
  (NFR-5).
- Prompt assembly open by default (`screen_trace.jsx:100`) — the current
  drawer keeps it collapsed; unchanged by this feature.

## Open questions
none
