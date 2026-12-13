#!/usr/bin/env python3
"""PostToolUse hook: keep a new unit test that breaks a rule although the unit-testing skill was loaded.

Without the skill a broken rule says nothing about the skill, so the hook stays quiet. It keeps one failure per rule
until that failure is handled, and checks neither tests that are already in HEAD nor files of an eval run: feedback
there would teach the rules to the run without the skill.
"""
import json
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402

MAX_CAPTURES = 10


def transcript_of(event):
    """The transcript of the subagent that made the call, or of the main session."""
    session = Path(event.get("transcript_path") or "")
    agent = event.get("agent_id")
    return session.with_suffix("") / "subagents" / f"agent-{agent}.jsonl" if agent else session


def skill_loaded(transcript):
    if not transcript.is_file():
        return False
    with transcript.open(encoding="utf-8") as lines:
        for line in lines:
            if harness.SKILL.name not in line:
                continue
            try:
                message = json.loads(line).get("message") or {}
            except (ValueError, AttributeError):
                continue
            content = message.get("content")
            if isinstance(content, str):
                if f"<command-name>/{harness.SKILL.name}</command-name>" in content:
                    return True
                continue
            for part in content or []:
                if not isinstance(part, dict) or part.get("type") != "tool_use":
                    continue
                call = part.get("input") or {}
                if part.get("name") == "Skill" and call.get("skill") == harness.SKILL.name:
                    return True
                if part.get("name") == "Read" and str(call.get("file_path", "")).endswith(
                        f"skills/{harness.SKILL.name}/SKILL.md"):
                    return True
    return False


def is_new_unit_test(path):
    if not path.name.endswith((".test.ts", ".test.tsx")) or ".it.test." in path.name or not path.is_file():
        return False
    if not path.is_relative_to(harness.REPO):
        return False
    if any(path.is_relative_to(d) for d in (harness.RUNS, harness.WORKSPACE, harness.EVALS)):
        return False
    rel = path.relative_to(harness.REPO).as_posix()
    known = subprocess.run(["git", "cat-file", "-e", f"HEAD:{rel}"], cwd=harness.REPO, capture_output=True)
    return known.returncode != 0


def broken_rules(path):
    """{check id: what is wrong} for the common regex checks."""
    broken = {}
    for grader in sorted((harness.EVALS / "_common").glob("*.md")):
        check, settings, text = harness.read_grader(grader)
        if settings["type"] == "regex":
            passed, evidence = harness.regex_check({**settings, "path": path.name}, path.parent)
            if not passed:
                broken[check] = f"{text.replace('TEST_FILE', path.name)} ({evidence})"
    return broken


def capture(path):
    """Keep this version under every newly broken rule; return the rules that were kept."""
    pending = harness.pending_captures()
    fresh = {check: text for check, text in broken_rules(path).items() if check not in pending}
    kept = dict(list(fresh.items())[:max(0, MAX_CAPTURES - len(pending))])
    for check, text in kept.items():
        folder = harness.CAPTURES / check
        folder.mkdir(parents=True)
        (folder / path.name).write_text(path.read_text())
        (folder / "note.md").write_text(f"{path.relative_to(harness.REPO).as_posix()}\n\n{check}: {text}\n")
    return kept


def main():
    event = json.load(sys.stdin)
    path = Path((event.get("tool_input") or {}).get("file_path") or "").resolve()
    if not is_new_unit_test(path) or not skill_loaded(transcript_of(event)):
        return
    kept = capture(path)
    if not kept:
        return
    rules = "\n".join(f"- {check}: {text}" for check, text in kept.items())
    message = (f"{path.name} breaks rules of the unit-testing skill, which was loaded:\n{rules}\n"
               f"Fix the test. This version is kept in {harness.CAPTURES.relative_to(harness.REPO)}/<rule>/. "
               "When the fix is done, use the eval-from-failure skill: make it an eval case or dismiss it.")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": message}}))


if __name__ == "__main__":
    main()
