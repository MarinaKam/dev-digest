# Demo: Export General Reviewer to CI and inspect CI runs

Scenario for `demo-video`, branch `feat/ci-export`.
Flows: `demo/feat-ci-export/01-export-wizard.flow.json` and
`demo/feat-ci-export/02-ci-runs.flow.json` (git-ignored).
The numbered lists below match the flow steps exactly. Captions are under 60 characters.

Setup: `http://localhost:3000`, API `http://localhost:3001`, 1440x900,
dark theme, English UI. Agent: **General Reviewer**,
`f5ffc7c4-3e97-4a19-8116-7391a51d6f51`.

Before recording, package checks, `pr-self-review`, the UI walkthrough and user
diff review must pass. This preparation does not establish those recording gates.
No secret values may appear in the saved prompt, skills or generated bundle.

## Video 1 — Export wizard: inspect a complete CI bundle

**Status:** ✅ recorded 2026-12-20 · [01-export-wizard.mp4](../../demo/feat-ci-export/01-export-wizard.mp4) · 19 s

**Preconditions:** The supplied agent exists, has a saved OpenRouter configuration
and at least one enabled skill. The bundled runner is available for preview generation.
An existing installation is not required for this flow.

**Changes data:** None. Preview generates files without saving an installation or
writing to GitHub. Leave configuration defaults and the review checkbox unchanged.
Do not click **Install** or **Copy files as a zip**.

Start on the agent's `?tab=ci` URL; wait for **Continuous integration**.

1. Caption: Export General Reviewer to CI.
2. Open the first Add to CI button.
3. Wait for Export to CI.
4. Wait for GitHub Actions.
5. Wait for Coming soon.
6. Caption: Choose GitHub Actions; more targets are coming.
7. Enter the target repository.
8. Click Continue.
9. Wait for the file preview.
10. Click .github/workflows/devdigest-review.yml.
11. Caption: Inspect the generated GitHub Actions workflow.
12. Click Continue.
13. Wait for GitHub review.
14. Caption: Review triggers and GitHub review or PR comment output.
15. Center OPENROUTER_API_KEY guidance.
16. Caption: Configure OPENROUTER_API_KEY in repository secrets.
17. Click Continue.
18. Wait for I have reviewed these files.
19. Caption: Review Install and Copy files as a zip; leave unchanged.
20. Click Close.
21. Wait for Continuous integration.
22. Caption: Return to General Reviewer's CI tab.

The Preview lists paths such as `.github/workflows/devdigest-review.yml` and
`.devdigest/agents/general-reviewer.yaml`; its readiness wait targets `textarea`.
Configure shows **Opened**, **Synchronize (new commits pushed)**, **Reopened**,
**GitHub review**, **PR comment** and **OPENROUTER_API_KEY**. Its readiness wait
uses **GitHub review**. Install readiness uses **I have reviewed these files**.
Close with the exact **Close** button locator and end on the CI tab.

## Video 2 — CI runs: import results and inspect agent history

**Status:** ✅ recorded 2026-12-20 · [02-ci-runs.mp4](../../demo/feat-ci-export/02-ci-runs.mp4) · 21 s

**Preconditions:** The installation PR has been merged and at least one completed
GitHub Actions review has an accessible result artifact for this agent. The imported
run comes from the documentation pull request that the exported agent reviewed
in GitHub Actions. The local
installation exists, GitHub access works, and `MarinaKam/dev-digest` uniquely
identifies the intended option in the page's installation select. Stop and report
unavailable artifacts or degraded refresh honestly.

Obtain approval for this recording's refresh before executing the flow.
Preparation alone does not authorize the import.

**Changes data:** Step 5 only: **Refresh from GitHub** imports finished runs into
the local database and may update installation metadata. The command retains
`changesData: true`. Selection changes only local UI state. No review or workflow
is launched.

Start at `/ci`; wait for the page heading **CI Runs**.

1. Caption: CI runs: import and inspect completed reviews.
2. Wait for Refresh from GitHub.
3. Select MarinaKam/dev-digest for refresh using the third select’s native value setter and a bubbling change event.
4. Caption: Choose the installation to refresh.
5. Click Refresh from GitHub.
6. Wait for `Imported ` (from `Imported {imported}; skipped {skipped}.`).
7. Wait for Open GitHub Actions run.
8. Caption: Refresh imports finished GitHub Actions reviews.
9. Center the first imported run.
10. Caption: Compare PR, repository, agent and verdict.
11. Caption: Inspect findings, cost, duration and reviewed SHA.
12. Center the Actions run link.
13. Caption: Each result links to its GitHub Actions run.
14. Open General Reviewer’s CI tab.
15. Wait for Continuous integration.
16. Caption: Return to General Reviewer's CI tab.
17. Wait for the agent history table.
18. Wait for Open GitHub Actions run.
19. Center General Reviewer’s CI run history.
20. Caption: General Reviewer keeps its own CI run history.

## Locator notes and validation

- Never wait on or find section labels: their uppercase appearance comes from
  CSS. Use page headings, actual buttons, the preview textarea and table selectors.
- `flow.md` lists `first` among supported find locators. The duplicate Add to CI
  buttons use `['find','first','button:has-text("Add to CI")','click']`.
- Continue and Close use exact button role/name locators. Repository entry uses
  `input[placeholder="owner/repository"]` and `MarinaKam/dev-digest`.
- The installation dropdown has no rendered `id`, `name` or `aria-label`.
  `flow.md` does not document `main select >> nth=2`. Step 3 therefore uses
  `document.querySelectorAll('main select')[2]`, checks its wrapping label
  contains **Installation to refresh**, resolves the unique **MarinaKam/dev-digest**
  option, sets its value with the native `HTMLSelectElement` setter, and dispatches
  a bubbling `change` event. This changes only local UI state.
- History readiness and centering use `table[aria-label="CI run history"]`;
  no section-label text lookup is used. Refresh retains its exact button name.
- Apart from step 3’s guarded selection, evals only scroll content into view.
  The runs table uses `table[aria-label="CI Runs"]`; the history table uses
  `table[aria-label="CI run history"]`. No persistent data changes or secret reads
  are performed through eval.
- Result waits use `Imported ` from **Imported {imported}; skipped {skipped}.**
  and the visible link text **Open GitHub Actions run** in both tables. A pre-existing row
  can satisfy the link wait; verify the refresh feedback and intended result
  during the later UI walkthrough.

**Validation:** Static JSON, caption, command and data-marker checks only.
Locators and case-sensitive strings were checked against CiRunsView, RunsTable,
CiRunHistory, CiTab and `client/messages/en/ci.json`.
No browser, live app, API, agent-browser, dry run or recording was executed here.
Native selection, scrolling and visible layout remain unverified. Video 2
remains not recorded; Video 1’s recorded status is unchanged. Installing, downloading, opening external links, changing
policy, starting reviews and entering secrets are not filmed.
