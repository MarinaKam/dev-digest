---
name: eval-from-failure
description: >
  Use when a unit test written by Claude turned out wrong: the user corrects it or says "this is a fail",
  "это фейл", "це фейл", a review finds a broken unit-testing rule, or the capture hook reports a kept
  version. Turns that real failure into an eval case of the unit-testing skill. Does NOT cover failures of
  other skills or agents, or product bugs that the tests found correctly.
---

# Eval From Failure

A real failure is a better eval case than an invented one. Record it while the wrong version still exists.

## 1. Get the failed answer

- Hook captures are in `.claude/skills/unit-testing-workspace/failures/<rule>/`: the test file and `note.md`. The
  hook keeps one per rule and stays quiet about that rule until the capture is gone, so handle each one.
- Otherwise save the wrong version to a temporary folder **before** fixing it, under its original file name.

## 2. Decide whether it needs a case

Skip it, and say why in one line, when:

- a case in `.claude/skills/unit-testing/evals/` already has a check that fails on this mistake in the same
  situation;
- the check is wrong and the test is fine. Propose a fix of the check instead.

Then drop the capture: `python3 .claude/skills/unit-testing/evals/harness.py dismiss <rule>`.

## 3. Prepare the fixture

Copy the source under test to a temporary folder. Cut it to the smallest code that still invites the mistake,
and remove comments, secrets and personal data. It may import only its own files, `zod` and `@devdigest/shared`.

## 4. Create the case

One check for this mistake; the common ones are added for you.

```bash
python3 .claude/skills/unit-testing/evals/harness.py add-case <case-name> \
  --source <fixture.ts> --failed <failed.test.ts> --good <fixed.test.ts> \
  --note "<what went wrong, where it was seen>" \
  --check <check-id> --statement "<what is true of a good answer>" \
  --pattern '<regex>' --match not_contains --flags m \
  --capture <rule>
```

- Use a regex when the answer can be read from the text. Leave out `--pattern`, `--match` and `--flags` when it
  needs judgement.
- The command refuses a regex that passes on the failed answer or fails on the fixed one. Fix the pattern, never
  the answers. It stores both as samples of the check.
- Then run `python3 .claude/skills/unit-testing/evals/harness.py selftest`. It must print `ok`.
- Word the check by "Keep the checks stable" in `evals/README.md`.
- Leave out `--capture` when there was none.

## 5. Report

Add the case to the tables in `evals/README.md`. Show the user the mistake, the new check and the case folder.
Do not commit and do not start eval runs until the user agrees.
