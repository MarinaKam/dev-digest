# Demo: L04 homework — Blast radius
<!-- generated from: docs/plans/blast-radius.md (T13), docs/plans/blast-radius/hw-requirements.md, docs/plans/blast-radius/test-prs.md, docs/demos/feat-l04-lab.md, docs/demos/feat-l03-homework.md, .claude/skills/demo-video/SKILL.md, server/src/modules/blast/*, server/src/modules/repo-intel/service.ts, client/messages/en/blast.json, client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/*, mcp-server/src/tools/get-blast-radius.ts -->

Scenario for the `demo-video` skill, branch `feat/l04-homework`. The homework
asks for one video of 1–3 minutes that follows LMS steps 1–7 of "How to check";
it goes first under "Screenshots / Demo" in the pull request. Lines that start
with `Caption:` appear on screen. Files go to `demo/feat-l04-homework/`
(git-ignored). Requirements: `docs/plans/blast-radius/hw-requirements.md` §3.

Setup: stack running (`./scripts/dev.sh`), 1440x900, dark theme. Plan:
`docs/plans/blast-radius.md`.

Before recording (you run these; agents never touch `:3001`):

1. Index `full` for the repo: `curl http://localhost:3001/repos/<repoId>/index-state`
   must print `status: full`. `<repoId>` is in the PR URL
   `/repos/<repoId>/pulls/<number>`.
2. The two test PRs of `docs/plans/blast-radius/test-prs.md` exist in the fork
   `MarinaKam/dev-digest` and were each opened once in DevDigest, so their
   changed files are stored (`pr_files` is filled only when the PR detail is
   fetched; a PR never opened shows an empty, not degraded, map when the index is `full`):
   - **PR A** `demo/blast-get-context`, changes `getContext` in
     `server/src/modules/_shared/context.ts`. Shows callers and endpoints. Its
     number is `<A>` below.
   - **PR B** `demo/blast-no-callers`, changes `buildRunTrace` in
     `server/src/platform/trace-builder.ts`. Shows the no-callers text. Its
     number is `<B>` below.
3. For step 5 (incomplete index) you name a repo or PR whose index is not
   `full` (`partial`, `degraded` or `failed`) and note it here:
   `[incomplete-index target — human input required]`. Do not delete index data
   to make one; open an existing repo in that state, or one that was never
   indexed.
4. MCP server registered in Claude Code as `devdigest` (see
   `mcp-server/README.md`), so the tool name is
   `mcp__devdigest__devdigest_get_blast_radius`.

---

## Video 1 — Blast radius: callers, endpoints, GitHub line, incomplete index, Claude Code

**Status:** ⏳ not recorded

**Preconditions:** the four items above. The five review agents are not needed:
the block makes no model call.
**Changes data:** none by default. Step 5b (Resync) enqueues an index job
**(changes data)**; film it only with your approval.

1. Open `/repos/<repoId>/pulls/<A>`, Overview tab, scroll to **Blast radius**.
   Caption: Overview: the blast radius of this PR at a glance
   *(LMS 1. One stats row: icon, number and label for symbols, callers,
   endpoints and cron, with the `Tree | Graph` switch on the right. The card has
   no separate summary line; the server's `summary` string stays in the route
   and MCP response. The card is capped at 640 px and its body scrolls.)*
2. Click the first changed symbol (`getContext`) to open it, then point at the
   `↳ file:line` rows and the endpoint chips under them.
   Caption: Under a symbol: its callers as file:line, endpoints below
   *(LMS 2. The first symbol is open by default; expand a second one. The server
   caps callers per symbol; hovering the callers chip shows "Up to N callers per
   symbol, one hop". Three callers (`intent`, `repo-intel`, `smart-diff` routes) show no
   endpoint: their route path is on the line after `app.get(`; see
   `docs/plans/blast-radius/test-prs.md`.)*
3. *(off camera, not filmed by the skill — screen recording)* In the editor open
   `server/src/modules/workspace/routes.ts` line 18 and
   `server/src/modules/polling/routes.ts` line 20: both call `getContext(...)`.
   Caption: The callers really call the changed function
   *(LMS 3. Both lines are named in `test-prs.md` as real call sites.)*
4. Back in the browser, click one `file:line` link.
   Caption: file:line opens exactly that line on GitHub
   *(LMS 4. The link points at the commit the index was built from
   (`indexed_sha`), so the line matches the indexed code. If it differs from the
   PR head the card shows a hint.)*
5. Open `/repos/<repoId>/pulls/<B>`, Overview, **Blast radius**.
   Caption: No callers: a clear text, not an empty screen
   *(LMS 5a. Expected text: "3 changed symbol(s), no downstream callers found."
   for `buildRunTrace`, `emptyPromptAssembly` and `BuildTraceInput`; shown only
   when the index is `full`.)*
   5b. Open the incomplete-index target from the preconditions, **Blast radius**.
   Caption: Incomplete index: a badge with the reason, not a silent zero
   *(LMS 5b. Badge "Incomplete index" with the reason text. Do not click
   **Resync** unless you approve it: it is **(changes data)**.)*
6. *(off camera, not filmed by the skill — screen recording)* In Claude Code ask:
   "Use the DevDigest tool to get the blast radius of PR #<A> in
   MarinaKam/dev-digest." Approve the call to
   `mcp__devdigest__devdigest_get_blast_radius` (arguments `repo` =
   `MarinaKam/dev-digest`, `pr` = `<A>`).
   Caption: Claude Code gets the same map from the MCP tool
   *(LMS 6. Compare `summary` and the caller count with step 1: the tool
   forwards `GET /pulls/:id/blast` unchanged.)*
7. Say or caption one sentence over the Overview block.
   Caption: Read from the ready index: no model call, no re-parse
   *(LMS 7. Spoken version: "The map is read from the index DevDigest built when
   it cloned the repo, so no model is called and the code is not parsed again.")*
8. Back on PR A, click **Prior PRs touching these files** to expand it.
   Caption: Earlier PRs that touched the same files
   *(Extra, as in the example video. A bordered accordion with a timeline; each
   row shows `#n` and title, author and date, and "Overlaps:" with the shared
   files. Rows come from DevDigest's own PRs.)*
9. Click **Graph** in the `Tree | Graph` switch, hover a symbol, then hover an
   endpoint. Optionally click **Full screen**.
   Caption: Graph view: hover a symbol to light up its downstream
   *(Extra, as in the example video. Four columns with headers and a legend;
   the graph scrolls horizontally when the card is narrow.)*

**Optional, not part of the 1–3 min cut:** MCP Inspector. From `mcp-server/` run
`pnpm inspect`, open `http://127.0.0.1:6274`, record with
`DEMO_BASE_URL=http://127.0.0.1:6274`, connect, open **Get blast radius**, enter
`repo` = `MarinaKam/dev-digest` and `pr` = `<A>`, click **Execute Tool**. The tool
is read-only (`readOnlyHint: true`) and changes no data. It does not replace the
Claude Code request of step 6.

**Not filmed by the skill:** steps 3 and 6. Step 3 runs in an editor and step 6 in
the Claude Code chat, so neither is a web page; record them separately as a
screen recording and cut them into the video.

**After recording:** close the two test PRs; neither is ever merged.
