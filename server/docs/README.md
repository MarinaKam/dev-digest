# server — docs

Long-lived explanations for `server/`: architecture, design decisions, how-tos.
One topic per file. `../README.md` stays the overview; link to it instead of
copying from it.

## Topics

- [Review run lifecycle](review-run-lifecycle.md) — from "Run Review" to a finished run, where state lives, and what the PR list derives from it.
- [Intent layer](intent-layer.md) — how a PR's intent is classified, stored and passed to the review prompt, with the call sequence.
