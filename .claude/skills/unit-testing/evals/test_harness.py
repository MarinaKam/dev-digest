"""Run: python3 -B .claude/skills/unit-testing/evals/test_harness.py"""
import contextlib
import io
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import harness

FAILED = "it.only('adds', () => {});\n"
FIXED = "it('adds', () => {});\n"


class HarnessTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        evals = self.root / "evals"
        shutil.copytree(harness.EVALS, evals)
        for name, value in {"REPO": self.root, "EVALS": evals, "SAMPLES": evals / "_samples"}.items():
            patch = mock.patch.object(harness, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.source = self.file("one.ts", "export const one = 1;\n")
        self.failed = self.file("one.test.ts", FAILED)
        self.good = self.file("fixed/one.test.ts", FIXED)

    def file(self, name, text):
        path = self.root / name
        path.parent.mkdir(exist_ok=True)
        path.write_text(text)
        return path

    def run_command(self, *args):
        """(exit message or None, printed text)"""
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["harness.py", *map(str, args)]), contextlib.redirect_stdout(out):
            try:
                harness.main()
            except SystemExit as error:
                return str(error.code), out.getvalue()
        return None, out.getvalue()

    def add_case(self, *extra):
        return self.run_command(
            "add-case", "no-focus", "--source", self.source, "--failed", self.failed, "--note", "focused test",
            "--check", "no-only", "--statement", "no it.only", "--match", "not_contains", *extra)[0]

    def test_the_checks_pass_their_samples(self):
        self.assertIsNone(self.run_command("selftest")[0])

    def test_selftest_reports_a_broken_pattern(self):
        path = harness.EVALS / "_common/02-no-snapshots.md"
        path.write_text(path.read_text().replace("(?:Inline)?", ""))
        self.assertIn("passes on a bad sample: inline snapshot", self.run_command("selftest")[0])

    def test_selftest_reports_a_check_without_samples(self):
        (harness.SAMPLES / "no-snapshots.ts").unlink()
        self.assertIn("no good sample in _samples/no-snapshots.ts", self.run_command("selftest")[0])

    def test_add_case_stores_samples_that_pass_the_selftest(self):
        self.assertIsNone(self.add_case("--pattern", r"\.only\(", "--good", self.good))
        self.assertEqual([kind for kind, _, _ in harness.samples("no-only")], ["good", "bad"])
        self.assertIsNone(self.run_command("selftest")[0])

    def test_add_case_refuses_a_useless_pattern_and_writes_nothing(self):
        for pattern, extra, message in (
                (r"\.only\(", (), "needs --good"),
                ("absent", ("--good", self.good), "does not catch this failure"),
                (r"\bit\b", ("--good", self.good), "would reject a correct test")):
            self.assertIn(message, self.add_case("--pattern", pattern, *extra))
        self.assertFalse((harness.EVALS / "no-focus").exists())
        self.assertFalse((harness.SAMPLES / "no-only.ts").exists())


if __name__ == "__main__":
    unittest.main()
