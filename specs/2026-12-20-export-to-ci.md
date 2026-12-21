# Spec: Export to CI

Spec ID: SPEC-2026-12-20-export-to-ci
Status: approved
Supersedes: none
Debate: resolved; final orchestrator decisions applied 2026-12-20. Build authorized.

## Problem and user

A repository maintainer needs to export a studio agent into GitHub Actions, review the exported configuration in a pull request, and see the resulting CI reviews in the studio. The lab requires a four-step wizard, an atomic installation PR, a shared manifest contract, authenticated results, and CI history. This is one cross-module feature; this stage specifies it without implementing it.

### Sources and current state

- Assignment: the supplied course document, sections “Частина 3 — Export to CI”, final acceptance, and the teacher's Export to CI prompt. Run constraints: `brief-common.md` and `brief-B.md` in the supplied temporary task directory.
- Fork inspected at `e9fe98dc`, initially clean. `server/src/modules/index.ts:35` registers no CI module; `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:18` handles skills/context/evals but not CI. The requested CI module, CI route page, and CiTab directories are absent.
- Existing contracts: `server/src/vendor/shared/contracts/eval-ci.ts:274` defines targets, files, manifest, export, installation and result summaries. The manifest exists; the export route mentioned in its comment does not yet exist. Its current default triggers include `reopened`; this feature makes it opt-in.
- Existing persistence: `server/src/db/schema/ci.ts:4` has installations and legacy CI summaries without sufficient provenance; `server/src/db/schema/runs.ts:8` has workspace-scoped `agent_runs`, nullable PR linkage and `source='local'|'ci'`. `server/src/modules/reviews/repository/run.repo.ts:171` currently creates only local runs. The reviews module owns writes to runs and traces (`server/AGENTS.md`, table ownership).
- Authentication: `server/src/adapters/auth/local.ts:8` explicitly supplies a local no-login identity. Workspace resolution alone is not proof that a CI result came from GitHub.
- Runner dependency: `chore/agent-runner:agent-runner/src/{manifest,artifact,context,index}.ts` and `package.json`. The runner validates the shared manifest, expects exactly one manifest, uses OpenRouter, and writes summary counts/cost/duration/name/version/PR number. It does not emit a full local trace, repository identity or reviewed SHA. Its build bundles reviewer-core and shared contracts.
- Debate snapshot: fork `e9fe98dc`; runner prerequisite `abdbd8e03848ddf8c6d43e68a2a230eca25e2ae9`; finish reference `1aaf3d071e7bcbcc1d4470b75bab0dad9310a5de`. The only pre-existing working-tree change was this untracked spec. Runner `src/github.ts:29–44` fetches a mutable PR diff and `:65–75` downgrades `APPROVE` to `COMMENT` without setting `commit_id`. These are acceptance dependencies, not behavior that workflow metadata can repair.
- Existing GitHub write operations already exist in `server/src/vendor/shared/adapters.ts:214–222`. However, `server/src/adapters/github/octokit.ts:299–364` retries the whole write sequence and updates refs with `force: true`; it is not safe to reuse unchanged for AC-9. The missing capabilities are identity/provenance reads and guarded installation writes, not a new general GitHub client.
- Reference: `upstream/lesson-7-lab/multiagents-finish:specs/2026-07-08-export-to-ci.md` and `server/src/modules/ci/{workflow,ingest,routes}.ts`; security change `b37f060e`. Adopt base-commit review configuration and pull-based artifact retrieval, not the reference's unpinned actions, name-only result attribution or current-agent threshold recomputation.
- Conventions considered: root/package AGENTS, server/client INSIGHTS, TESTING, root/package spec indexes, and the spec-creator format. No existing indexed spec is superseded. Source code, not live application data, grounds this draft.

## Goals / Non-goals

Goals: one OpenRouter agent per repository installation; a complete, inspectable GitHub Actions bundle; safe installation/update PRs; grounded reviews and policy-based checks; verified, durable CI history in the existing run model.

Non-goals: other CI generators, multi-agent exports, changes to the runner package or reviewer-core, model calls during export, automatic secret creation, automatic branch-protection changes, automatic merge, inbound unauthenticated result upload, memory export beyond an empty file, attached studio project documents, CI finding editing, and rebuilding the PR feed. The target repository's administrator and merged default/base configuration are trusted; compromised maintainers, GitHub or the model provider are outside this feature's threat boundary.

## User stories

- US-1: As a maintainer, I want to inspect and configure an export before making repository changes.
- US-2: As a maintainer, I want a reviewable installation PR or a ZIP when repository write access is unavailable.
- US-3: As a maintainer, I want CI to review untrusted changes with trusted configuration and enforce the selected severity threshold.
- US-4: As a studio user, I want verified CI history with repository, PR and commit provenance.
- US-5: As an agent owner, I want to see installation state and change policy without rewriting historical results.

## Acceptance criteria (EARS)

- AC-1: WHEN the user selects **Add to CI** in the agent CI tab, the system shall open **Target → Preview → Configure → Install**, preserving choices on Back and discarding unsaved wizard state on Cancel.
  Observable: all four steps, keyboard navigation and cancel; no repository or installation writes before Install. Covers: US-1.
- AC-2: WHEN Target is shown, the system shall recommend GitHub Actions and show CircleCI, Jenkins and Generic CLI disabled with “Coming soon”.
  Observable: unsupported targets cannot advance or succeed through the API. Covers: US-1.
- AC-3: WHEN Preview is requested, the system shall show every shipped path and its contents, including `.devdigest/agents/<slug>.yaml`, enabled skill files, empty `.devdigest/memory.jsonl`, the bundled runner and `.github/workflows/devdigest-review.yml`.
  Observable: preview, downloaded ZIP and installation commit have identical files for the accepted configuration; only workflow content is editable. Covers: US-1, US-2.
- AC-4: WHEN an agent is exported, the system shall serialize its saved model, prompt, enabled skills in their configured order, strategy and `ci_fail_on` into the shared `AgentManifest`, using deterministic collision-free repository-relative slugs.
  Observable: studio and bundled runner accept the same YAML using the same schema; empty skills remain valid; unsupported non-OpenRouter agents receive an actionable error before installation. Covers: US-1, US-3.
- AC-5: IF the runtime `agent-runner/` source or required build input is missing, THEN export shall fail with a clear runner-unavailable error before changing GitHub or recording an installation.
  Observable: a small helper unit test with a fake file reader proves missing directory, missing entry point and unavailable required bundle files; no hardcoded replacement runner or read from another checkout. Export reads the complete prebuilt `agent-runner/dist/` at runtime, including emitted chunks, and never builds or installs packages inside an HTTP request. The prerequisite owner supplies the build and its revision/dependency inventory; a source-only merge is insufficient. Covers: US-2.
- AC-6: WHEN Configure is shown, the system shall default to `pull_request` events `opened` and `synchronize`, offer `reopened`, and offer `github_review` (recommended), `pr_comment` and `none` publication modes.
  Observable: selected values appear in the final workflow; text explains that review mode uses the review API and can request changes, while every mode can fail the CI check. The supplied runner submits a clean review as `COMMENT`, not formal `APPROVE`; the UI must disclose that limitation. A computed CI verdict is distinct from a GitHub review event. Covers: US-1, US-3.
- AC-7: WHEN workflow content is edited or Configure changes, the system shall require a final matching preview and reject edits that violate AC-11–AC-14 before ZIP download or PR creation.
  Observable: edits are retained or explicitly reset, never silently overwritten; unsupported structural edits show an error. Configure owns trigger/publication settings. Text editing permits only a literal display name and a designated leading comment block; all other bytes must match the canonical generated template for those settings. Reject expressions in editable literals, extra YAML documents, aliases, duplicate keys and structural edits. This is constrained template editing, not a general YAML security validator. Covers: US-1, US-3.
- AC-8: WHEN **Open a PR with these files** succeeds, the system shall put the entire bundle in one commit on `devdigest/ci`, based on the target repository's resolved default branch, and return the open PR URL without updating the default branch.
  Observable: one complete commit and one PR; installation is `pending`, not `active`; no partial successful installation. Covers: US-2.
- AC-9: IF an export is repeated, concurrent, stale or partially failed, THEN the system shall reconcile the existing managed branch/PR before retrying and refuse to overwrite unrelated branch changes or another agent's installation.
  Observable: identical retries reuse the PR, updates add at most one new complete commit, conflicting updates return 409, and a PR-creation failure exposes recovery information without claiming success. The accepted preview includes the expected default-branch and managed-branch revisions; writes must not silently rebase or overwrite a concurrent commit. Removed/renamed managed manifests and skills are deleted in the same commit, preserving unrelated files and exactly one manifest. No force push or destructive rollback. A retained branch after merge that cannot advance safely returns explicit manual recovery guidance; automatic branch deletion/rebasing is out of scope. Covers: US-2.
- AC-10: WHEN **Copy files as a zip** is selected, the system shall download the accepted bundle without GitHub writes or a successful installation record.
  Observable: a usable ZIP with the same paths/content as Preview; missing write permission leaves download available. Instructions identify manual secret setup and how to return to PR installation for studio tracking. Covers: US-2.
- AC-11: The emitted workflow shall use only `pull_request`, exactly `contents: read` and `pull-requests: write`, a directly executed bundled runner, and full commit SHA references for any supporting actions.
  Observable: no `pull_request_target`, comment triggers, marketplace review action, floating action tags or extra permission grants; job timeout is 15 minutes and newer pushes cancel superseded runs for the same PR. Covers: US-3.
- AC-12: WHEN a review executes, the workflow shall obtain the runner, manifests, skills and dependency/configuration metadata from the immutable PR base commit before giving the review process secrets, and shall never execute scripts or dependencies from the reviewed PR head.
  Observable: modifying/deleting/replacing any exported review input in the PR cannot change its effective reviewer; absent trusted base runner skips review with a setup notice; workflow/config changes are visibly identified and cannot be ingested as a trusted approval merely because they produced an artifact. The generated job checks out trusted base content into a clean location, disables persisted checkout credentials, and runs no PR-head package scripts, actions, hooks or dependencies. A modified workflow can remove its own guard: base checkout alone is not proof for that case. Final H-4 explicitly excludes a writer changing the workflow itself; see Known limits. Covers: US-3.
- AC-13: IF a PR is from a fork or `OPENROUTER_API_KEY` is unavailable, THEN the keyed analysis shall not produce an approval; fork runs shall skip the keyed job and missing-key runs shall report a configuration failure.
  Observable: the key enters only from GitHub Actions Secrets into the trusted review step; no secret value occurs in exported files, artifacts, logs, trace or errors. Install instructions never ask the wizard to read the Actions secret. Covers: US-3.
- AC-14: WHEN PR text or a diff reaches review, the system shall preserve reviewer-core's untrusted-input wrapping and mandatory grounding gate, and shall keep PR data out of executable shell interpolation.
  Observable: hostile branch/title/body/comment text remains data; fixed model-output fixtures retain identical grounding behavior; invalid line references never become published findings. The diff and any published review are bound to the immutable event head/base SHAs, not the PR's latest state when a request arrives. A force-push during review must not relabel findings as reviewing the new head. Runner behavior is supplied by the runner owner under final H-3; this worktree does not replace it. Covers: US-3.
- AC-15: WHEN a grounded review completes, the workflow shall publish according to `post_as`, preserve `devdigest-result.json` even when the gate fails, and return a nonzero review check for findings at or above the exported threshold.
  Observable: `critical`, `warning`, `any` (including suggestions), and `never` policies use runner/core semantics; zero grounded findings are a successful empty review; execution failure is not a clean verdict. Review-step outcome, policy verdict, publication outcome and workflow conclusion are distinct: the current runner writes its artifact before posting, so a posting failure may leave a valid result and a failed job. Missing/ambiguous execution evidence never becomes approval. Install text names the stable required-check identity separately from the editable workflow display name and states that ruleset/branch protection must be configured separately to block merging. Covers: US-3.
- AC-16: WHEN the user refreshes CI history, the system shall retrieve result artifacts only through the authenticated GitHub Actions API for workspace-owned tracked installations and validate repository ID, workflow identity, run attempt, PR number, reviewed commit SHA and trusted configuration revision before accepting a result.
  Observable: no caller-supplied result JSON is accepted by a public studio endpoint; arbitrary matching artifact names, another repository/workflow/agent, mismatched SHA and unverified provenance produce no accepted run. Verification is against that execution's immutable revisions, not today's PR head/base. Run ID alone does not prove an artifact's attempt: the trusted producer must bind its output to the attempt and the verifier must corroborate it through GitHub. Self-reported IDs or hashes from a changed workflow are insufficient. Covers: US-4.
- AC-17: WHEN a result passes provenance and schema validation, the system shall persist its summary as `agent_runs.source='ci'` with the installation/agent linkage and immutable CI metadata, including external PR and job URL even without an internal PR row.
  Observable: CI Runs reads back the persisted run after restart; no second independent legacy summary is treated as authoritative; unknown score/tokens/cost remain unknown rather than invented. Covers: US-4.
- AC-18: IF the same workspace, repository ID, Actions run ID and attempt are imported repeatedly or concurrently, THEN the system shall retain exactly one run and its matching metadata atomically.
  Observable: repeated refresh, reinstall, retry after failure and restart do not duplicate rows; a different attempt remains a distinct historical execution; an older SHA cannot replace a newer result. Installation/agent attribution is immutable data attached to that identity, not an extra key that permits duplicate executions. A conflicting payload for an already accepted identity is rejected, not updated. Covers: US-4.
- AC-19: IF artifacts are missing, expired, malformed, oversized or unverifiable, or GitHub is unavailable, THEN refresh shall preserve existing history and report skipped/degraded results without fabricating successful reviews.
  Observable: other valid results can import; failed/cancelled jobs without artifacts appear as refresh diagnostics with unknown findings/verdict, separate from durable verified history; errors are redacted. No fabricated `agent_runs` result is inserted for a missing artifact. Covers: US-4.
- AC-20: WHEN CI Runs is opened, the system shall list only CI-sourced runs with repository, PR, agent, verdict, finding count, cost, duration, reviewed SHA and Actions job link.
  Observable: loading, empty, failed refresh and populated states; null cost differs from zero; repository/agent filters are linkable; a missing job URL is unavailable rather than a fabricated link. Covers: US-4.
- AC-21: WHEN the agent CI tab is opened, the system shall show its per-repository installations, status, installed workflow version and CI history, with **Fail CI on** persisted through the existing agent update contract.
  Observable: policy survives reload; missing installations have an Add to CI empty state; unrelated agents' installations are absent. Covers: US-5.
- AC-22: WHEN an agent policy changes or an installation PR changes state, the system shall distinguish desired settings from installed settings and retain each historical result's original threshold/configuration.
  Observable: an unmerged PR is pending, a merged verified configuration is active, a closed unmerged PR is not installed, drift requires an update PR; old verdicts do not change when the studio agent is edited. Covers: US-5.

## Edge cases

- EC-1: First install PR has no runner on its base — AC-12; setup is not falsely shown as reviewed.
- EC-2: Fork PR, missing model secret, provider failure, grounding removes everything — AC-13–AC-15.
- EC-3: Deleted/foreign-workspace agent or installation — AC-9, AC-16; return 404 before external calls or writes.
- EC-4: Existing `devdigest/ci` branch belongs to a user or another agent — AC-9; conflict, no overwrite.
- EC-5: GitHub commit succeeds but PR creation or local persistence fails — AC-9; reconcile remote state on retry, no distributed-transaction claim.
- EC-6: Agent/skill edits after preview — AC-3, AC-7; invalidate stale preview and require regeneration before install.
- EC-7: Names collide, empty skills, unsafe paths or symlinks — AC-4–AC-5; deterministic slugs, bounded regular-file reads, no escape from the bundle roots.
- EC-8: Re-run, parallel refresh, out-of-order completion, service restart — AC-18.
- EC-9: Large/malformed ZIP, duplicate result entries, forged counts or missing provenance — AC-16, AC-19.
- EC-10: Repository renamed or transferred — AC-16; numeric identity must match tracked installation; ownership mismatch requires reconnection.
- EC-11: Configuration modified in the PR, including workflow YAML — AC-7, AC-12, AC-16; cannot establish a trusted clean result from the modified workflow alone.
- EC-12: Manual ZIP installation — accepted limitation: no automatic discovery/tracking; return to the managed installation path for studio history (AC-10).
- EC-13: Agent or skill rename, removed skill, reinstall, and managed branch retained after merge — AC-9, AC-18; stable ID-derived paths, explicit deletion of obsolete managed paths, no second manifest or duplicate import.
- EC-14: Force-push during diff retrieval or publication; rerun after the PR/base advanced — AC-14, AC-16; original SHA identity must survive, or the result is unverified.
- EC-15: Successful artifact write followed by failed GitHub publication, or failed upload after a completed review — AC-15, AC-19; execution status and policy verdict must not be collapsed.

## Non-functional requirements

- NFR-1: Zero model calls during preview, export, ZIP creation or refresh. Only CI execution spends model tokens.
- NFR-2: One tracked agent per target repository; a second agent receives an explicit conflict, matching the dependent runner's single-manifest contract.
- NFR-3: Result intake permits at most 1 MiB compressed and 1 MiB actually decompressed result data, exactly one result entry, nonnegative finite cost/duration and integer counts with `findings_count = critical + warning + suggestion`. Counts are capped at 10,000; cap violations reject rather than allocate proportionally.
- NFR-4: Refresh handles one selected installation per request, at most 100 recent workflow runs, and a 60-second overall budget with resumable progress and an explicit incomplete-history indicator. Network requests time out within 30 seconds each, capped by the remaining request budget. No unbounded all-installation scan, polling or automatic model retry is introduced.
- NFR-5: New screens support keyboard operation, labelled controls, modal focus restoration and announced errors; text contrast target is WCAG 2.1 AA. No secrets or raw credentials appear in UI diagnostics.
- NFR-6: Persistence of an accepted summary, deduplication identity and provenance succeeds or fails as one unit. No claim of exactly-once external execution; only idempotent local import.

## Cross-module interactions

The client sends configuration to the CI module. CI reads the agent's saved configuration and skills, obtains a runtime runner bundle, and asks the GitHub adapter for a commit/PR. GitHub executes the exported runner with reviewer-core. The studio later pulls authenticated artifacts; CI verifies them and delegates run persistence to the reviews owner. Failures remain visible at the boundary where they occur.

```mermaid
sequenceDiagram
    actor Maintainer
    participant UI as Wizard and CI history
    participant CI as Studio CI module
    participant GH as GitHub
    participant Runner as Trusted bundled runner
    participant Runs as Reviews persistence
    Maintainer->>UI: Preview and configure
    UI->>CI: Export accepted snapshot
    CI->>GH: Atomic commit and installation PR
    GH-->>UI: PR URL via CI response
    Maintainer->>GH: Review, configure secrets, merge
    GH->>Runner: pull_request using base configuration
    Runner->>GH: Review/comment, check outcome, result artifact
    UI->>CI: Refresh tracked installations
    CI->>GH: Authenticated artifact and provenance retrieval
    GH-->>CI: Result, run, repository and workflow identity
    CI->>Runs: Verified summary and immutable provenance
    Runs-->>UI: Persisted CI history via CI response
```

## Provenance

| Input | Producer/source | Freshness and identity | Missing/degraded behavior |
|---|---|---|---|
| Agent model/prompt/strategy/policy | Saved studio agent/version | Captured together at preview; rechecked before install | Missing/changed agent rejects or invalidates preview |
| Skill content/order/version | Enabled agent skill links | Same export snapshot; deterministic slug mapping | Missing linked skill fails; zero skills valid |
| Runner and dependencies | Complete runtime `agent-runner/dist/`, built by its owner from this repository's runner/core/shared sources | Build revision and dependency inventory supplied with the bundle | Missing/incomplete/unidentified build fails before writes; export performs no compilation |
| Workflow settings/edits | Wizard user | Final validated preview | Unsupported or unsafe edit rejected |
| Repo and branch | User selects repo; authenticated GitHub metadata resolves ID/default branch | Numeric repository ID and exact base SHA | No access fails PR path, ZIP remains available |
| PR diff/title/body | GitHub PR at reviewed head SHA | Immutable reviewed SHA; untrusted text | Missing/inconsistent diff fails review |
| PR branch/comments | GitHub/user content | Never executable configuration; comments do not trigger CI | Not needed for review execution |
| Secrets | GitHub Actions Secrets for model; studio SecretsProvider for GitHub retrieval | Read only at use; never copied into export | Key missing prevents keyed review/authenticated refresh |
| Model output | OpenRouter through runner/core | Grounded against the captured diff | Model failure has no synthetic approval |
| Result summary | Runner `devdigest-result.json` | Bound to verified Actions run/attempt and actual reviewed SHA by H-3 producer evidence | Invalid/missing summary cannot become a clean verdict; the present runner lacks sufficient evidence |
| Repository/PR/SHA/run/job identity | Authenticated GitHub API, not artifact claims alone | Exact run attempt; verify workflow/config revision | Any ambiguity rejects import |
| Manifest/model/dependency provenance | Trusted base bundle metadata plus GitHub run metadata | Immutable configuration used by that execution | Missing evidence yields unverified/skipped result |
| Installation/history UI | Workspace-scoped persisted installations and CI runs | Installed version distinct from current agent settings | Loading/empty/degraded views preserve last known history |

## Contracts

All API fields are snake_case. These are required external shapes, not a task plan.

- `AgentManifest`: retain the existing schema and runner-compatible fields `name`, `provider`, `model`, `system_prompt`, `skills`, `strategy`, `ci_fail_on`. Version/dependency metadata may be a separate exported metadata file so this worktree does not require runner changes. Both studio and bundle consume the server's shared schema.
- `POST /agents/:id/export-ci`: `repo`, `target='gha'`, `action='files'|'open_pr'`, `post_as`, allowed `triggers`, `workflow_override` and `preview_revision`. Returns all `files`, nullable `installation`, nullable `pr_url` and the revision. Like the finish reference, the browser builds the ZIP from the validated `files` response; it makes no GitHub writes. The consistency token covers exported bytes and repository slug, is re-derived before download/install, and is not authorization. GitHub resolves the default branch during installation; destination revision snapshots remain a follow-up.
- `GET /agents/:id/ci`: installations for the workspace-owned agent. `GET /ci/installations`: the workspace's installations for the refresh selector. Fields include ID, agent, repository, target, status, workflow version, exported policy, PR URL and timestamp. The UI compares desired and last-exported policy; complete drift reconciliation is a follow-up.
- `POST /ci/refresh`: required workspace-owned `installation_id`; returns imported/skipped counts, `degraded`, a redacted message and `incomplete`. Checks at most 100 recent runs within 60 seconds. Continuation cursors and individual job diagnostics are follow-ups. Request bodies contain selectors, never result JSON or arbitrary download URLs.
- `GET /ci/runs`: at most 200 newest workspace CI runs with repository/PR, agent, status, verdict, findings, nullable cost/duration, reviewed SHA, Actions link, configuration version and retained policy. Repository/agent filters are linkable client-side over this bounded history.
- Existing agent update contract: `ci_fail_on` remains `critical|warning|any|never` (`contracts/knowledge.ts:463`); a change affects subsequent exports, not deployed configuration or historical verdicts.
- `CiResultArtifact`: preserve the existing summary fields for compatibility; the final H-3 runner contract governs available producer evidence; B must not invent fields that the producer does not emit. For the supported runner, require explicit severity counts, positive PR number, finite nonnegative duration and runner version; the loose existing optional fields are not defaults proving a clean review. Resolve authoritative provenance from authenticated run metadata and trusted base configuration; do not attribute by mutable agent name alone. Aggregate artifacts do not justify manufacturing findings or complete local traces.
- Persisted lab CI provenance retains configuration version, reviewed head SHA, run/attempt and exported threshold. Full model/dependency and base-SHA provenance remain runner/integration follow-ups. Use a CI provenance record rather than populating unknown prompt/tokens fields in a fabricated `RunTrace`.
- Persistence decision: extend the existing CI schema with a one-to-one provenance link to `agent_runs`, workspace/numeric repository identity and the unique execution key from AC-18. Use an additive `ci_run_metadata` relation and leave legacy `ci_runs` untouched; do not maintain its legacy count/cost/status fields as a second authoritative summary or rewrite unknown legacy rows as verified. `agent_runs` owns cost, duration, count and execution status; provenance owns external identity, severity breakdown, exported policy and configuration. Keep nullable internal PR linkage. Database uniqueness and the cross-owner transaction are required, not an in-memory deduplication set. One additive generated migration is justified; no `runs.ts` change is required for the nullable fields already present.
- Errors: 400 invalid configuration/workflow; 404 missing or foreign-workspace resource; 409 stale preview/branch/installation conflict; 400 unsupported target/provider; 503 missing runner or unavailable dependency. GitHub failures carry redacted retry/recovery guidance. No result acceptance on failed verification.

### Authentication decision

Use the lab's explicitly permitted **verified channel** and the reference's pull-based design: the authenticated endpoint carrying result bytes is GitHub's Actions artifact API, accessed with the studio's existing GitHub credential. The studio exposes refresh selectors, not inbound result upload. This avoids requiring GitHub-hosted runners to contact a local API or adding `id-token: write`, which contradicts the required permissions.

This is an explicit interpretation of brief B's “authenticated endpoint”: it does **not** propose an authenticated public studio push endpoint. The course document has first priority under the common rules and expressly allows another verified channel. `LocalNoAuthProvider` must never be cited as CI-result authentication. GitHub download authentication alone is also insufficient: the accepted artifact must satisfy AC-12 and AC-16 provenance binding.

## Untrusted inputs

- PR diff/title/body/comments, branch names and PR file contents: data only; no shell interpolation; prompt text uses the existing injection guard and `wrapUntrusted()`; model findings pass grounding before publication.
- Workflow edits: restricted supported changes, revalidated on the server for both installation and download. Do not let an override bypass fork gating, base configuration selection, pinned actions or secret handling.
- Artifact/archive/JSON fields: bounded parsing, schema validation and count consistency; no execution, arbitrary URL fetching, path extraction or name-only identity matching. Duplicate entries and decompression beyond limits reject.
- Names/slugs/repository references: validate exact structure and repository identity; prevent absolute paths, traversal, collisions and symlink escape. All display content remains escaped text.
- Model output/errors: untrusted, escaped and redacted; never execute suggestions or turn a provider failure into approval.
- Reviewed PR configuration changes cannot replace the base-loaded runner/manifest/skills. Workflow-file writers are outside this guarantee under final H-4; no independent workflow attestation is claimed.

### Accepted trust limit (final H-4 decision)

The generated template protects base-loaded review inputs while that template is the code executing. Someone with write access who edits the workflow itself can change what runs. The orchestrator explicitly accepted this narrower reference-level contract: a required DevDigest Review check plus branch protection/rulesets is the control; independent execution attestation is not part of this lab. GitHub artifact authentication is a transport guarantee, not a claim of immunity to a malicious workflow writer. See [GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use).

Separately, the Actions event's `GITHUB_SHA` can denote a merge commit, not the PR head; retain these identities separately. A current PR API read is not historical proof. See [GitHub pull-request event semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request). The [workflow-run API](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run) exposes run/attempt metadata, which must corroborate producer evidence; downloading from that API alone does not certify the reviewed input.

## Ownership and merge order

These boundaries are recorded because the lab explicitly requires file ownership; they are not implementation tasks.

| Owner | Scope |
|---|---|
| B | `server/src/modules/ci/**`; minimal additions in `server/src/adapters/github/**`; `server/src/db/schema/ci.ts` only for necessary installation/provenance persistence |
| B | `client/src/app/ci/**`; agent editor's new `CiTab/**` and minimal tab registration in existing `AgentEditor.tsx` **and** `client/src/app/agents/[id]/_components/constants.ts`; `client/src/lib/hooks/ci.ts`, `ci-runs.ts`; feature message namespaces, including the CI tab label in `client/messages/en/agents.json` |
| Shared, B additive edits after A | `client/src/vendor/ui/nav.ts` (or actual navigation equivalent), `server/src/modules/index.ts`, `server/src/adapters/mocks.ts`, server `vendor/shared/contracts/**` and byte-identical client mirror |
| A | Multi-agent services, PR feed/picker and multi-agent screens; finding attribution contracts. B consumes A's attribution and does not redefine it |
| Runner prerequisite owner | `agent-runner/**`, including any runner compatibility/security change; B reads and bundles it at runtime and never creates or edits it |

Merge the runner prerequisite first, then worktree A (`multi-agent-review`), then update B to that base and merge B (`export-to-ci`). Coordinate additive shared contracts and navigation; do not import upstream branches wholesale.

**Owner handoffs resolved:** the final decisions below grant the required additive scope to B and assign runner delivery to its owner.

### Final orchestrator decisions (supersede debate handoffs)

- H-1: B owns minimal additive container, shared adapter ports (both copies), Octokit and mock wiring. Existing callers retain their contracts.
- H-2: B owns additive reviews-repository terminal CI writes, CI metadata and one generated migration if needed.
- H-3: the runner owner supplies the finish-branch runner plus PromptSkill adaptation. Export reads all prebuilt `agent-runner/dist/` files; missing build is an actionable failure. B never edits the runner.
- H-4: accepted trust contract is the finish reference: base configuration restoration, authenticated ingest with schema/repository/SHA validation, pull_request, limited permissions and Actions Secrets. No independent workflow attestation gate.

These final decisions take precedence over stronger guarantees and obsolete owner gates in the debate record below. All AC-IDs remain stable. The lab implements the reference-level contract; the following stronger debate requests are follow-ups, not build gates.

## Known limits

- A writer who edits the workflow itself can change what runs. Require the DevDigest Review check and configure branch protection/rulesets separately. This feature does not attest workflow execution independently.
- Runner implementation and build delivery belong to the runner PR. The inspected finish artifact does not carry run-attempt/configuration attestation; authenticated GitHub run metadata is the lab provenance source. Immutable diff/publication behavior is owned by that runner, not reimplemented here.
- Managed branch updates are atomic commits; GitHub commit, PR creation and local persistence are separate operations. No distributed exactly-once guarantee or automatic destructive recovery.
- Preview/configuration consistency is enforced locally and by server validation. Durable preview snapshots, cross-process install locking and complete drift reconciliation are follow-ups.
- Historical policy is retained when imported; legacy artifacts do not themselves attest the policy used. Artifact refresh is bounded and reports unavailable results without inventing reviews.
- Integration, live GitHub execution, browser acceptance, restart/concurrency and independent adversarial acceptance are orchestrator checks. Unit checks do not certify those boundaries.

For the client, tab constants are the fork's equivalent registration point (`client/src/app/agents/[id]/_components/constants.ts:14`); adding only `AgentEditor.tsx` would leave the tab unreachable. The CI namespace needs no loader modification: `client/src/i18n/request.ts:16–23` discovers message files. Keep the wizard under CiTab and make the CI Runs screen use its own view/hooks, without imports of another route's private components. Tests of helpers belong in `server/test/`, not next to CI sources as in the upstream reference; that test location is included in B's required helper-test allowance.

## Resolved decisions

1. Scope: GitHub Actions, one OpenRouter agent per repository; unsupported targets remain visibly disabled. This matches the available runner and avoids generator placeholders.
2. Data: `agent_runs` is authoritative; CI metadata supplies provenance and deduplication, through the existing table owner. Do not reuse the legacy CI summary as an independent result store.
3. UX: explicit final preview, constrained YAML editing, default branch resolved from GitHub, honest pending/drift/failed states, ZIP fallback without claiming installation.
4. Quality: no model/network benchmark promise; concrete resource limits and provenance checks above. No new dependencies or runner edits.
5. Integration: authenticated pull channel and immutable base configuration under final H-3/H-4. Validate schema and authenticated repository/SHA metadata; no public raw-result ingest and no new runner attestation gate.
6. Failures: reject unsafe/ambiguous identity or stale configuration, reconcile partial remote installation on retry, preserve known history during degraded refresh. Historical policy never follows the mutable studio agent.

## Debate and decisions (historical; final decisions above govern)

**Problem:** the draft describes the lab's feature but assumes stronger runner, adapter and persistence behavior than this fork provides. The debate chooses the smallest design that preserves the requirements and exposes dependencies instead of hiding them behind validation language.

**Done when:** each significant choice has alternatives and costs, observable acceptance criteria match the actual producer/consumer contracts, and every out-of-scope dependency has an owner and a delivery criterion. This is specification readiness, not runtime acceptance. No plan or product code is part of this stage.

Costs below are **build / rollback / maintenance**, relative to this lab: L = low, M = medium, H = high. Defer means leaving the affected lab requirement unmet; it is not a successful implementation.

| Contested point | Options and costs | Chosen decision, reason and evidence |
|---|---|---|
| D-1 — target breadth and installation count | A: four working generators and multiple manifests (H/M/H: new runtimes and routing). B: GitHub Actions and one agent, disable alternatives (L/L/L: existing runner shape). C: ZIP-only/defer managed install (L/L/L, misses lab PR/history acceptance). | **B.** Keep the required wizard/PR/history, avoid unsupported generator placeholders. Runner `src/manifest.ts:35–57` explicitly rejects multiple manifests. No multi-agent CI framework. AC-1–AC-4, NFR-2. |
| D-2 — runtime bundle production | A: compile/install inside export (H/M/H: network/toolchain/process failure in request). B: read all prebuilt files at runtime (L/L/L: existing runner build; owner must supply it). C: export source and install in target CI (M/M/H: expands trusted dependency surface). | **B.** Reference `server/src/modules/ci/service.ts:28–73` reads all ncc chunks; runner `package.json` provides `npm run build`, and `.gitignore` excludes `dist/`. Treat a missing build as 503, not permission to install or emit a stub. H-3 owns build provenance and runtime compatibility proof. AC-5. |
| D-3 — editable YAML and accepted preview | A: arbitrary YAML plus security linter (H/L/H: equivalent YAML forms and alternate steps). B: fixed template with designated literal/comment edits, Configure owns options (L/L/L). C: read-only preview (L/L/L, loses the requested editing). | **B.** Covers the requested editable workflow with a bounded grammar, no new YAML-parser dependency; the server package declares no YAML parser (`server/package.json:25–56`). Recompute a stateless revision of the complete bundle before ZIP/PR; no snapshot service or preview DB table. Stale settings, runner bytes or destination heads invalidate acceptance. AC-3, AC-7. |
| D-4 — ZIP implementation and fallback | A: hand-written archive implementation (M/L/M: extra format maintenance). B: use the existing server `fflate` dependency and a validated binary ZIP response (L/L/L). C: browser archive dependency (M/M/M: forbidden install and second packaging path). | **B.** `server/package.json:36` already supplies `fflate`; `server/src/modules/skills/import/archive.ts:58–120` demonstrates bounded streaming intake. ZIP creation and artifact intake are different operations; do not reuse the skill-specific importer wholesale. Files/ZIP require no GitHub writes or fake installation, and no resolved default branch when offline. AC-10, NFR-3. |
| D-5 — installation updates and retries | A: reuse current `commitFiles` unchanged (L/H/H: force push and repeated commits). B: guarded Git Data commit, reconcile exact branch/tree/PR state (M/L/M). C: automatic branch rebasing/deletion or distributed transaction manager (H/H/H). | **B.** Existing `octokit.ts:299–364` force-pushes and retries a whole mutation. Preserve existing callers; use a guarded capability for CI. A commit is atomic, but commit + PR + local DB is not: expose partial recovery and reconcile retries. Detect stale destination revisions; delete only obsolete managed files, never unrelated files. A branch that cannot advance safely yields 409. AC-8–AC-9; H-1 supplies the port. |
| D-6 — authentic result transport | A: push to a public studio endpoint with token/OIDC (H/M/H: public reachability, credentials, extra permissions). B: explicit pull through authenticated GitHub APIs (M/L/M). C: trust caller JSON or a familiar artifact name (L/H/H: fails authentication). | **B.** The assignment permits a verified channel; the finish reference uses pull ingest. Local identity (`server/src/adapters/auth/local.ts:8`) is not proof of a CI producer. Retain explicit workflow/repository/attempt/config verification and reject ambiguity. No webhook, public endpoint or background synchronizer. AC-16; H-1/H-3/H-4. |
| D-7 — reviewed SHA and review event | A: infer reviewed input from Actions metadata and promise APPROVE (L/H/H: describes behavior the runner does not perform). B: prerequisite-owner correction and honest COMMENT/request-changes UX (M/M/L). C: B rewrites/wraps generated runner code (H/H/H: violates ownership and creates another review engine). | **B.** Runner `src/github.ts:29–44` reads the mutable PR diff, and `:65–75` omits `commit_id` and converts APPROVE. The finish security patch does not solve immutable diff identity. Pre/post current-head checks alone cannot prove which diff was consumed. H-3 must provide a pinned input/publication contract and a trusted attempt binding; hold dependent acceptance until delivered. AC-6, AC-14–AC-16. |
| D-8 — config/workflow trust | A: base-only checkout and post-run verification, claim all workflow tampering prevented (L/L/H: false assurance). B: independently enforced execution trust boundary (H/M/M: owner/platform decision). C: explicitly narrow the contract to trusted workflow writers (L/L/L, requires user/orchestrator approval). | **Reject A's broad claim; keep base-only checkout as a necessary control. H-4 chooses B or authorizes C outside this debate.** Do not invent an external action/service or silently weaken AC-12/AC-13. Finish `workflow.ts:105–125` restores `.devdigest` from base but its containing workflow remains changeable. See the trust-limit section and official GitHub sources above. Full security acceptance is deferred, not declared solved. |
| D-9 — authoritative run model and deduplication | A: only legacy `ci_runs` (L/L/M: fails `source='ci'` requirement). B: `agent_runs` plus one-to-one CI provenance through the owners' transaction (M/M/L: one migration and explicit ownership). C: fabricate a full `RunTrace` to hold metadata (M/H/H: invented tokens/prompts and incompatible consumers). | **B.** `schema/runs.ts:8–43` already supports source, nullable PR and unknown metrics; `schema/ci.ts:14–28` lacks durable execution identity. Deduplicate by workspace/repository/run/attempt across reinstalls. H-2 provides writes through the facade and shared transaction; B may join for reads. No finding rows or attribution edits are needed for the current aggregate artifact. AC-17–AC-18. |
| D-10 — verdict, status and refresh scope | A: infer approval from a green job, recompute against current agent, poll everything (L/M/H: wrong history and unbounded work). B: retain exported policy, separate execution/publication from verdict, explicit bounded refresh per installation (M/L/L). C: durable scheduler/event journal for every missing artifact (H/H/H). | **B.** Runner `src/run.ts` writes the artifact before posting; `AgentManifest.ci_fail_on` is the execution's policy (`eval-ci.ts:308`). Missing artifacts are diagnostics, not zero-finding results. Preserve accepted history after expiry/revocation; label it historical, never evidence about a new SHA. AC-15, AC-19–AC-22, NFR-4. |
| D-11 — fork wiring and shared ownership | A: B edits every needed file opportunistically (L/H/H: conflicts and ownership violations). B: enumerate narrow owner handoffs, minimal tab/nav registration and additive contracts (M/L/L). C: route-local adapter construction/direct table writes to stay inside the path list (L/H/H: violates architecture). | **B.** `server/AGENTS.md` requires container injection/table ownership; `container.ts:76–79,206–213` has no CI participant. The client needs both tab registration files and automatically discovers message namespaces. H-1/H-2 remain prerequisites, not implicit B permission. No A-owned findings or multi-agent files are changed. |

### Consolidated invariant records and acceptance matrix

The review snapshot is recorded above; all implementation verdicts below are **UNVERIFIED**. These are bounded work packages, not serial repair instructions. Evidence is source inspection, not an executed exploit or end-to-end test. The orchestrator owns one independent acceptance pass after each package is implemented; repeat only for changed code or an unresolved criterion.

| Finding / owner | General invariant and threat boundary | Original evidence | Sibling mutations / required end-to-end proof | Verdict |
|---|---|---|---|---|
| CI-TRUST-1 — runner/security owners with B ingest | Only the grounded result from the identified trusted configuration reviewing the identified immutable PR input may produce the accepted policy verdict. Trace: saved config → preview → exported base bundle → immutable diff → grounding → publication/artifact → GitHub verification → persisted history. PR authors control head files/text, including workflow changes in the declared boundary; merged base/studio DB/GitHub are trusted. Compromised trusted maintainers/providers remain excluded. | Runner mutable diff/unpinned post (`src/github.ts:29–75`), summary without execution identity (`src/artifact.ts:37–49`), and a removable workflow restore guard (finish `workflow.ts:105–125`). H-3/H-4 are required. | Independently change repo, agent, PR, head/base/merge SHA, run/attempt and policy; replay an old attempt after a rerun; mutate workflow and all self-reported metadata together; remove/replace manifest/skill/runner/package metadata; fork, missing secret, malicious text, all-grounded-out and publication failure. Prove the Actions check/review and CI Runs agree after restart; altered workflow produces no trusted approval. Run an adversarial bypass pass beyond the original mutable-diff example. | UNVERIFIED; acceptance blocked |
| CI-INSTALL-1 — B plus shared-port owner | An accepted preview maps to exactly one complete, reviewable managed commit without overwriting concurrent/user changes or publishing a different snapshot. Trace: saved configuration → preview revision → validation → ZIP/branch update → PR → installation read-back. Authorized maintainer requests are trusted intent; destination refs, stale requests and concurrent writers may change independently. | `octokit.ts:310–350` reads a parent then force-updates; current file payload only adds/replaces (`adapters.ts:188–200`). It cannot establish AC-9 unchanged. | Agent/skill rename, removed skill, stale runner bytes, destination branch race, foreign branch, same/different concurrent payloads, remote success with lost response, PR failure, local persistence failure, restart and retry, retained merged branch. Verify the actual remote tree and PR plus local pending record; invalid ZIP/PR overrides follow the same rejection path. | UNVERIFIED |
| CI-HISTORY-1 — reviews/CI persistence owners | One verified execution has one immutable canonical run and matching provenance in its workspace. All severity-derived values use retained policy, and unknown metrics remain null. Trace: verified result → atomic run/provenance/unique identity write → read-back → repeat refresh → UI. Request selectors/artifacts and concurrency are untrusted; committed DB ownership is authoritative. | `run.repo.ts:171–200` forces local source/running state and completion metrics; `schema/ci.ts` lacks provenance/uniqueness. | Foreign/deleted agent/install/workspace; independently and jointly conflicting identity/count fields; missing severity counts, negative/nonfinite metrics, duplicate/oversized ZIP entries; reinstall and repeated/concurrent import; failure between writes; restart; expiry/revoked credentials; current-policy change. Inject a later transactional write failure and prove no orphan or duplicate via CI history. Accepted old history remains immutable and is not relabeled current. | UNVERIFIED; H-2 pending |

For each record, the acceptance owner must retain the original regression, a different sibling mutation, table-driven/property mutations where practical, final-consumer evidence and an adversarial attempt to bypass validation. Record concrete commands/test/artifact locators when they exist. The build-stage restriction on new test files does not waive these proofs: update existing tests/use the permitted helper tests, and leave isolated DB/browser/GitHub evidence to the orchestrator. No `HOLDS` verdict is justified by this document or a typecheck alone.

**Remaining delivery items:** runner build availability and later integration/demo evidence; H-1–H-4 are resolved above. They are explicit delivery/contract gates; there are no unanswered design questions for B to guess around. The simplest alternatives were selected wherever they meet the requirement; unresolved guarantees are surfaced rather than converted into extra infrastructure without authorization.

## Verification and acceptance handoff

For this debate stage: inspect sources, verify required sections/AC coverage and whitespace. Because the spec is untracked, `git diff --check` alone misses it; also inspect `git diff --no-index --check /dev/null specs/2026-12-20-export-to-ci.md` (exit 1 can mean that the files differ; whitespace errors appear in its diagnostics). No package implementation checks or model sessions are needed for a spec-only edit.

For the later build stage, run in the named package and quote results:

- `server/`: `pnpm typecheck`, `pnpm lint`, `pnpm lint:arch`, `pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- `client/`: `pnpm typecheck`, `pnpm lint`, `pnpm test`.
- Shared contract changes require both typechecks. No new broad test suite: update existing tests and add only small helper unit tests, including the fake-reader missing-runner case required by brief B.
- The orchestrator owns isolated integration checks (`pnpm exec vitest run .it.test` in server), browser checks, real GitHub demonstration and model spending. This stage and the build worker do not run Docker/e2e, start services, open the live app, install packages or mutate git.
- Demo acceptance: review installation PR permissions/secret references; merge in a disposable fork; run a same-repository test PR; demonstrate CRITICAL failing the configured required check, safe fork skipping, configuration-tampering rejection and authenticated result read-back on CI Runs.
- Required invariant acceptance matrix: normal/empty/error reviews; pending→active→drifted installations; same/foreign workspace and repository; preview/ZIP/PR/refresh entry points; partial write/retry/restart; duplicate/concurrent runs and new attempts; missing/expired artifacts and revoked GitHub access; PR modifications to workflow/runner/manifest/skills; historical policy after edits. Final consumers are the exported check/publication and persisted CI history. Serious findings use `invariant-closure` before implementation/closure; successful schema parsing alone is not proof.

## Open questions

None. Final orchestrator decisions above govern the build. Historical debate findings are retained as evidence; stronger claims remain unverified follow-ups, not owner handoffs.
