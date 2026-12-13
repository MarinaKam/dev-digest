#!/usr/bin/env python3
"""PostToolUse hook: when a new unit test breaks a common rule, keep that version and tell Claude.

It checks only files that are not in HEAD, so older tests stay quiet, and never files of an eval run: feedback
there would teach the rules to the run without the skill.
"""
import json
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402


def main():
    event = json.load(sys.stdin)
    path = Path(event.get("tool_input", {}).get("file_path") or "").resolve()
    if not path.name.endswith((".test.ts", ".test.tsx")) or ".it.test." in path.name or not path.is_file():
        return
    if not path.is_relative_to(harness.REPO):
        return
    if any(path.is_relative_to(d) for d in (harness.RUNS, harness.WORKSPACE, harness.EVALS)):
        return
    rel = path.relative_to(harness.REPO).as_posix()
    if subprocess.run(["git", "cat-file", "-e", f"HEAD:{rel}"], cwd=harness.REPO, capture_output=True).returncode == 0:
        return
    broken = []
    for grader in sorted((harness.EVALS / "_common").glob("*.md")):
        check, settings, text = harness.read_grader(grader)
        if settings["type"] == "regex":
            passed, evidence = harness.regex_check({**settings, "path": path.name}, path.parent)
            if not passed:
                broken.append(f"- {check}: {text.replace('TEST_FILE', path.name)} ({evidence})")
    if not broken:
        return
    capture = harness.CAPTURES / rel.replace("/", "__")
    if not capture.exists():
        capture.mkdir(parents=True)
        (capture / path.name).write_text(path.read_text())
        (capture / "note.md").write_text(f"{rel}\n\n" + "\n".join(broken) + "\n")
    message = (f"{rel} breaks rules of the unit-testing skill:\n" + "\n".join(broken)
               + f"\nFix the test. This version is kept in {capture.relative_to(harness.REPO)}. When the fix is done, "
               "use the eval-from-failure skill to decide whether it becomes an eval case.")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": message}}))


if __name__ == "__main__":
    main()
