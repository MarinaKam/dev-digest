"""Run: python3 -B .claude/skills/unit-testing/evals/test_capture_hook.py"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import capture_hook as hook
import harness

BAD = "const a = 1;\nexpect(a).toBe(1);\n"
GOOD = "// one stays one\nexpect(1).toBe(1);\n"
SKILL_CALL = {"type": "tool_use", "name": "Skill", "input": {"skill": "unit-testing"}}
READ_CALL = {"type": "tool_use", "name": "Read", "input": {"file_path": "/r/.claude/skills/unit-testing/SKILL.md"}}
EVALS_READ = {"type": "tool_use", "name": "Read", "input": {"file_path": "/r/.claude/skills/unit-testing/evals/README.md"}}


class CaptureHookTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        for name, value in {"REPO": self.root, "RUNS": self.root / ".task-runs", "WORKSPACE": self.root / "ws",
                            "CAPTURES": self.root / "ws/failures"}.items():
            patch = mock.patch.object(harness, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.session = self.root / "session.jsonl"
        self.transcript(self.session, SKILL_CALL)

    def transcript(self, path, *calls):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"message": {"role": "assistant", "content": list(calls)}}) + "\n")

    def write(self, name, source, **event):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(source)
        payload = {"transcript_path": str(self.session), "tool_input": {"file_path": str(path)}, **event}
        out = io.StringIO()
        with mock.patch.object(sys, "stdin", io.StringIO(json.dumps(payload))), contextlib.redirect_stdout(out):
            hook.main()
        return out.getvalue()

    def test_keeps_a_broken_test_when_the_skill_was_loaded(self):
        self.assertIn("contract-comments", self.write("a.test.ts", BAD))
        self.assertEqual((harness.CAPTURES / "contract-comments/a.test.ts").read_text(), BAD)

    def test_the_end_of_an_object_is_not_a_comment(self):
        source = "const a = {\n  b: 1,\n};\nexpect(a.b).toBe(1);\n"
        self.assertIn("contract-comments", self.write("a.test.ts", source))

    def test_reading_the_skill_file_counts_as_loaded(self):
        self.transcript(self.session, READ_CALL)
        self.assertTrue(self.write("a.test.ts", BAD))

    def test_quiet_without_the_skill(self):
        for calls in ([], [EVALS_READ]):
            self.transcript(self.session, *calls)
            self.assertEqual(self.write("a.test.ts", BAD), "")
        self.assertEqual(harness.pending_captures(), [])

    def test_quiet_when_the_transcript_is_missing(self):
        self.assertEqual(self.write("a.test.ts", BAD, transcript_path="/none.jsonl"), "")

    def test_a_subagent_is_judged_by_its_own_transcript(self):
        self.assertEqual(self.write("a.test.ts", BAD, agent_id="x1"), "")
        self.transcript(self.root / "session/subagents/agent-x1.jsonl", SKILL_CALL)
        self.assertTrue(self.write("a.test.ts", BAD, agent_id="x1"))

    def test_one_reminder_per_rule_until_it_is_dismissed(self):
        self.assertTrue(self.write("a.test.ts", BAD))
        self.assertEqual(self.write("b.test.ts", BAD), "")
        self.assertIn("no-snapshots", self.write("c.test.ts", "// s\nexpect(x).toMatchSnapshot();\n"))
        with contextlib.redirect_stdout(io.StringIO()):
            harness.dismiss(mock.Mock(capture="contract-comments"))
        self.assertTrue(self.write("b.test.ts", BAD))

    def test_stops_at_the_limit(self):
        for n in range(hook.MAX_CAPTURES):
            (harness.CAPTURES / f"rule-{n}").mkdir(parents=True)
        self.assertEqual(self.write("a.test.ts", BAD), "")
        self.assertEqual(len(harness.pending_captures()), hook.MAX_CAPTURES)

    def test_ignores_good_integration_and_eval_run_files(self):
        self.assertEqual(self.write("a.test.ts", GOOD), "")
        for name in ("a.it.test.ts", "a.ts", ".task-runs/r1/a.test.ts"):
            self.assertEqual(self.write(name, BAD), "", name)

    def test_dismiss_refuses_a_path_outside_the_captures(self):
        (self.root / "ws/keep").mkdir(parents=True)
        with self.assertRaises(SystemExit):
            harness.dismiss(mock.Mock(capture="../keep"))
        self.assertTrue((self.root / "ws/keep").is_dir())


if __name__ == "__main__":
    unittest.main()
