# Demo: Export General Reviewer to CI and inspect CI runs

Scenario for `demo-video`, branch `feat/ci-export`.
Flow: `demo/feat-ci-export/01-export-wizard.flow.json` (git-ignored).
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

## Locator notes and validation

- Never wait on or find section labels: their uppercase appearance comes from
  CSS. Use page headings, actual buttons, the preview textarea and table selectors.
- `flow.md` lists `first` among supported find locators. The duplicate Add to CI
  buttons use `['find','first','button:has-text("Add to CI")','click']`.
- Continue and Close use exact button role/name locators. Repository entry uses
  `input[placeholder="owner/repository"]` and `MarinaKam/dev-digest`.
- The native installation dropdown uses `select` on `main select`, with the
  repository's visible option label. This avoids its styled section label.
  Confirm that the page still has one select at recording time.
- History readiness and centering use `table[aria-label="CI run history"]`;
  no section-label text lookup is used. Refresh retains its exact button name.
- All evals only scroll content into view. No assertion evals, clicks, selection,
  data changes or secret reads are performed through eval.
- Result waits use **Imported** and **Open GitHub Actions run**. A pre-existing row
  can satisfy the link wait; verify the refresh feedback and intended result
  during the later UI walkthrough.

**Validation:** Static JSON, caption, command and data-marker checks only.
The locator corrections use strings supplied by the user as verified in the app.
No browser, live app, API, agent-browser, dry run or recording was executed here.
Native selection, scrolling and visible layout remain unverified. The video
remains not recorded. Installing, downloading, opening external links, changing
policy, starting reviews and entering secrets are not filmed.
