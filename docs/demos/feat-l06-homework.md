# Demo: Eval Pipeline — from a reviewed finding to a comparison of two prompts

Scenario for the `demo-video` skill, branch `feat/l06-homework`. Each `## Video N` becomes one file in
`demo/feat-l06-homework/` (git-ignored). Lines that start with `Caption:` appear on screen.
The story is the one the homework asks for: finding, case, run, metrics, prompt change, second run,
comparison.

Setup for every video: stack running with the code of this branch, 1440x900, dark theme. The agent is the
**Security Reviewer** (`openrouter`, `deepseek/deepseek-v4-flash`); its ten curated cases are loaded with
`pnpm eval:load-cases --agent "Security Reviewer"`.

The user approved every data-changing step and the paid runs before the recording (limit: $2 in total
for the sensitivity test and the videos; one run of 12 cases costs less than one cent).

---

## Video 1 — Cases: turn reviewed findings into eval cases

**Status:** ✅ recorded 2026-12-13 · [01-eval-cases.mp4](../../demo/feat-l06-homework/01-eval-cases.mp4) · 31 s

**Preconditions:** repo `MarinaKam/image-parser-lab`; pull request #7 with the accepted Security Reviewer
finding "Mutation of shared detector.name across calls…" (`cli.py:155-165`) and one undecided finding, pull
request #10 with the dismissed finding "reuse_identity cache key omits phrases…" (`sam3.py:107-113`). Both were checked by hand:
the first is right, the second is a false alarm (the assembler adds the request parameters to the key).
**Changes data:** adds two cases to the Security Reviewer (10 to 12 cases). The two findings were accepted and
dismissed in a first attempt of this recording, which showed a defect of the dialog; the app has no undo for a
decision, so this video starts from decided findings.

1. Open pull request #7, tab **Agent runs**, the Security Reviewer's findings.
   Caption: An undecided finding cannot become an eval case yet
2. Expand the accepted finding below it.
   Caption: This one was accepted: the agent was right
3. Click **Turn into eval case**.
   Caption: The preview freezes the file's diff and states the expectation
4. Click **Save case** **(changes data)**.
   Caption: Nothing is stored before this click
5. Open pull request #10, tab **Agent runs**, the dismissed finding.
   Caption: A false alarm, dismissed: the key does get the request parameters
6. Click **Turn into eval case**.
   Caption: A dismissed finding becomes a "must not flag" draft
7. Correct the lines to 131–139, where the function really is.
   Caption: The label is mine: the finding cited the wrong lines
8. Click the confirmation **(changes data)**.
   Caption: Saving confirms that the agent must stay silent here
9. Open the Security Reviewer, tab **Evals**.
   Caption: The set now holds 12 cases; each change gave it a new version

---

## Video 2 — Run: metrics and one failed case

**Status:** ✅ recorded 2026-12-13 · [02-eval-run.mp4](../../demo/feat-l06-homework/02-eval-run.mp4) · 27 s

**Preconditions:** video 1 recorded; no run in progress.
**Changes data:** one paid run, 12 model calls.

1. Open the Security Reviewer, tab **Evals**, and click **Run evals**.
   Caption: The dialog names the model, the calls and what an eval does not send
2. Click **Start run** **(changes data)**.
   Caption: The run is frozen now: later edits cannot change it
3. *(off camera)* Wait for the first finished trials, then hold on the history row with the progress.
   Caption: Progress grows without a reload
4. *(off camera)* Wait until the run is done (up to 25 min).
5. Scroll to the metric cards.
   Caption: Recall, precision and grounding pass rate, counted by plain code
6. Scroll to the history and open the run, then scroll to its first failed case.
   Caption: A failed case shows what was expected and what came
7. Scroll on.
   Caption: Kept findings are marked: match, in zone or unlabelled

---

## Video 3 — Compare: a bad prompt, the second run and the trend

**Status:** ✅ recorded 2026-12-13 · [03-compare-runs.mp4](../../demo/feat-l06-homework/03-compare-runs.mp4) · 37 s

**Preconditions:** video 2 recorded. After the recording the original prompt is restored and checked by its
SHA-256.
**Changes data:** the prompt of the Security Reviewer (restored afterwards) and one paid run, 12 model calls.

1. Open the Security Reviewer, tab **Config**.
   Caption: Now a deliberately bad change of the prompt
2. Replace the prompt by "You are a spelling checker. Report only spelling mistakes in comments. Ignore
   everything else." **(changes data)**.
   Caption: The security rules are gone: only spelling counts now
3. Click **Save agent** **(changes data)**.
   Caption: Saving gives the prompt a new version
4. Tab **Evals**, **Run evals**, **Start run** **(changes data)**.
   Caption: The same 12 cases, the same model, a new prompt
5. *(off camera)* Wait until the run is done (up to 25 min).
6. Select the two latest runs and click **Compare**.
   Caption: Older run first: every metric with its difference in points
7. Scroll to the prompt difference.
   Caption: The word diff shows exactly what changed
8. Open **Eval Dashboard**, then the Security Reviewer.
   Caption: Runs on different case sets are not joined by a line
9. Focus a point of the chart.
   Caption: Model, prompt, dataset, cost and trials of each run

**Not filmed:** creating a case by hand and the field errors (covered by tests and the UI check), the delete
confirmation, the `pnpm eval:load-cases` command.
