# DevDigest review in CI

The folder `.devdigest/` and the workflow `.github/workflows/devdigest-review.yml`
were written by the DevDigest Export Wizard (agent "General Reviewer"). Together
they run that reviewer on every pull request of this repository in GitHub Actions.

| Path | What it is |
|---|---|
| `.devdigest/agents/general-reviewer.yaml` | the agent manifest: model, system prompt, strategy, linked skills, "Fail CI on" |
| `.devdigest/skills/*.md` | the bodies of the skills the manifest names |
| `.devdigest/memory.jsonl` | the agent's memory export; empty until the memory feature exists |
| `.devdigest/runner/` | the bundled `agent-runner`: one `index.js` built with ncc, no install step in CI |
| `.devdigest/installation.json` | marker the studio reads to recognise this installation |

## How a run works

1. A pull request is opened or gets a new commit (`pull_request: opened, synchronize`).
2. The job checks out the **base** commit, so the runner and the manifest come from
   the default branch, never from the pull request under review.
3. The runner fetches the pull request diff, leaves out `.devdigest/**` and the
   workflow file, runs the review engine with the grounding gate and posts a
   GitHub review.
4. It writes `devdigest-result.json` and uploads it as the artifact `devdigest-result`.
5. In the studio, **CI Runs → Refresh from GitHub** downloads the artifact and
   shows the run. The workflow never calls the studio.

## What you need

- The secret `OPENROUTER_API_KEY` under Settings → Secrets and variables → Actions.
- Pull requests from forks are skipped: they get no secrets.
- To block a merge on a critical finding, make the check `DevDigest Review`
  required in a ruleset or in branch protection. A red job alone blocks nothing.

## Limits seen so far

- One model call has a 12 minute budget. A pull request with a very large diff
  (about 6,500 changed lines in the first run here) used it up and the job failed
  without a review. Small and medium pull requests are not affected.
- Someone who can edit the workflow file can change what runs.

## Change or remove it

Change the agent in the studio and export again: the wizard opens an update pull
request from the branch `devdigest/ci`. To switch the review off, delete
`.github/workflows/devdigest-review.yml`.
