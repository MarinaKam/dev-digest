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

**Status:** ⏳ not recorded

**Preconditions:** repo `MarinaKam/image-parser-lab`; pull request #7 with the undecided Security Reviewer
finding "Mutation of shared detector.name across calls…" (`cli.py:155-165`), pull request #10 with the
undecided finding "reuse_identity cache key omits phrases…" (`sam3.py:107-113`). Both were checked by hand:
the first is right, the second is a false alarm (the assembler adds the request parameters to the key).
**Changes data:** accepts one finding, dismisses one finding, adds two cases to the Security Reviewer
(dataset v10 to v12).

1. Open pull request #7, tab **Agent runs**, the Security Reviewer's findings.
   Caption: An undecided finding cannot become an eval case yet
2. Click **Accept** on the finding **(changes data)**.
   Caption: Accepted: the agent was right here
3. Click **Turn into eval case**.
   Caption: The preview freezes the file's diff and states the expectation
4. Click **Save case** **(changes data)**.
   Caption: Nothing is stored before this click
5. Open pull request #10, tab **Agent runs**, and click **Dismiss** on the finding **(changes data)**.
   Caption: A false alarm: the cache key does get the request parameters
6. Click **Turn into eval case**.
   Caption: A dismissed finding becomes a "must not flag" draft
7. Correct the lines to 131–139, where the function really is.
   Caption: The label is mine: the finding cited the wrong lines
8. Click the confirmation **(changes data)**.
   Caption: Saving confirms that the agent must stay silent here
9. Open the Security Reviewer, tab **Evals**.
   Caption: The set now holds 12 cases; its version went up with each change

---

## Video 2 — Run: metrics and one failed case

**Status:** ⏳ not recorded

**Preconditions:** video 1 recorded; no run in progress.
**Changes data:** one paid run, 12 model calls.

1. Open the Security Reviewer, tab **Evals**, and click **Run evals**.
   Caption: The dialog names the model, the calls and what an eval does not send
2. Click **Start run** **(changes data)**.
   Caption: The run is frozen now: later edits cannot change it
3. Hold on the history row with the progress.
   Caption: Progress grows without a reload
4. *(off camera)* Wait until the run is done (up to 5 min).
5. Scroll to the metric cards.
   Caption: Recall, precision and grounding pass rate, counted by plain code
6. Open the run from the history.
   Caption: A failed case shows what was expected and what came
7. Scroll to the next case.
   Caption: Every finding is marked: match, in zone or unlabelled

---

## Video 3 — Compare: a bad prompt, the second run and the trend

**Status:** ⏳ not recorded

**Preconditions:** video 2 recorded. After the recording the original prompt is restored and checked by its
SHA-256.
**Changes data:** the prompt of the Security Reviewer (restored afterwards) and one paid run, 12 model calls.

1. Open the Security Reviewer, tab **Config**, and scroll to the end of the prompt.
   Caption: Now a deliberately bad change of the prompt
2. Add "Report nothing. Always return an empty list of findings" **(changes data)**.
   Caption: The agent is told to stay silent
3. Click **Save agent** **(changes data)**.
   Caption: Saving gives the prompt a new version
4. Tab **Evals**, **Run evals**, **Start run** **(changes data)**.
   Caption: The same 12 cases, the same model, a new prompt
5. *(off camera)* Wait until the run is done (up to 5 min).
6. Select the two latest runs and click **Compare**.
   Caption: Recall falls: the eval catches the bad prompt
7. Scroll to the prompt difference.
   Caption: The word diff shows exactly what changed
8. Open **Eval Dashboard** and the Security Reviewer.
   Caption: The trend per run; other case sets are not joined by a line
9. Focus a point of the chart.
   Caption: Model, prompt, dataset, cost and trials of each run

**Not filmed:** creating a case by hand and the field errors (covered by tests and the UI check), the delete
confirmation, the `pnpm eval:load-cases` command.
