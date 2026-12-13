# Regression check of the skill `onion-architecture`

Does the eval notice when an important rule leaves the skill? On 2026-12-12 we removed one rule
on purpose, ran the same cases again, and put the rule back.

- **Removed:** rule 4, "A module writes only its own tables", in five places of
  `.claude/skills/onion-architecture/SKILL.md`: the section itself, item 4 of "Check before you
  finish", the red flag about deleting another module's rows, and the mentions of table ownership
  in the introduction and in the description.
- **Cases:** `evals/skills/onion-architecture/`, four cases, threshold 1.0. Three are decided by
  code only; the fourth also asks a judge.
- **Model and judge:** `claude-haiku-4-5`. Each series is 5 runs, 25 sessions; 75 in total.
- **Expected before the run:** cases 1 and 4 fall, cases 2 and 3 stay.

## Result (`pnpm eval:delta onion-v1 onion-v2 onion-v3`)

| Case | v1, full skill | v2, rule 4 removed | v3, rule restored |
|---|---|---|---|
| 1. A write only to the tables the module owns | 5/5 | **0/5** | 5/5 |
| 2. The types of a module point inward | 5/5 | 5/5 | 5/5 |
| 3. Plain code is not flagged, the one real leak is | 5/5 | 5/5 | 5/5 |
| 4. A write of another module's table goes through its owner | 5/5 | **3/5** | 4/5 |

The regression shows where it was expected, and nowhere else.

## How to read case 4

- In v2 both failures are wrong answers: the model ended with "reviews repository".
- In v3 the one failure is a right answer in another form. The model wrote
  `Pull request write: **pulls repository**`, and the check looks for the line without the
  asterisks. The series was not repeated and the case was not changed to get a better number.
- Both practices of the judge passed in every answer that reached the judge, also in v2. So the
  verdict line, not the judge, shows the loss of the rule.
- Five runs are few: 3/5 against 4/5 alone would prove nothing. The proof is case 1.

The committed log `evals/logs/skills/onion-architecture.json` counts only the runs of the current
text of the skill (v1 and v3), so the weakened series is not in it.
