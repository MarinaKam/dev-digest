"""Run: python3 -B .claude/skills/unit-testing/evals/test_harness.py"""
import contextlib
import io
import json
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
        (harness.SAMPLES / "no-snapshots.txt").unlink()
        self.assertIn("no good sample in _samples/no-snapshots.txt", self.run_command("selftest")[0])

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
        self.assertFalse((harness.SAMPLES / "no-only.txt").exists())



PASSING = {"numPassedTests": 2, "numFailedTests": 0, "numTotalTests": 2, "numFailedTestSuites": 0, "testResults": []}
CAUGHT = {"numPassedTests": 1, "numFailedTests": 1, "numTotalTests": 2, "numFailedTestSuites": 1, "testResults": [
    {"status": "failed", "assertionResults": [
        {"status": "passed", "fullName": "fine"}, {"status": "failed", "fullName": "rejects a bad email"}]}]}
NOT_LOADED = {"numPassedTests": 0, "numFailedTests": 0, "numTotalTests": 0, "numFailedTestSuites": 1, "testResults": [
    {"status": "failed", "assertionResults": [], "message": "SyntaxError"}]}


def vitest(report, note="", returncode=0):
    return harness.VitestResult(report, returncode, note)


class MutateTest(HarnessTest):
    def setUp(self):
        super().setUp()
        for name, value in {"WORKSPACE": self.root / "workspace", "RUNS": self.root / ".task-runs"}.items():
            patch = mock.patch.object(harness, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.case = harness.EVALS / "expiring-invite"
        self.write_mutants([
            {"name": "ttl", "file": "invite.ts", "find": "ttlHours = 72", "replace": "ttlHours = 24"},
            {"name": "trim", "file": "invite.ts", "find": "email.trim().toLowerCase()", "replace": "email.toLowerCase()"},
            {"name": "check", "file": "invite.ts", "find": "!normalized.includes('@')", "replace": "false"}])
        self.outputs = harness.WORKSPACE / "iteration-1/expiring-invite/with_skill/outputs"
        shutil.copytree(self.case / "files", self.outputs)
        (self.outputs / "invite.test.ts").write_text("// the tests\n")

    def write_mutants(self, mutants):
        (self.case / "mutants.json").write_text(json.dumps(mutants))

    def mutate(self, results):
        with mock.patch.object(harness, "run_vitest", side_effect=results):
            return self.run_command("mutate", 1)

    def snapshot(self):
        return {p.name: p.read_bytes() for p in self.outputs.iterdir()}

    def test_selftest_reports_a_find_that_is_missing_or_ambiguous(self):
        self.write_mutants([
            {"name": "gone", "file": "invite.ts", "find": "not in the file", "replace": "x"},
            {"name": "twice", "file": "invite.ts", "find": "email", "replace": "x"},
            {"name": "same", "file": "invite.ts", "find": "ttlHours = 72", "replace": "ttlHours = 72"},
            {"name": "same", "file": "nope.ts", "find": "a", "replace": "b"}])
        message = self.run_command("selftest")[0]
        for text in ("gone: find occurs 0 times", "twice: find occurs", "same: replace equals find",
                     "name is not unique", "nope.ts does not exist"):
            self.assertIn(text, message)

    def test_selftest_reports_a_case_without_mutants(self):
        (self.case / "mutants.json").unlink()
        self.assertIn("expiring-invite/mutants.json is missing", self.run_command("selftest")[0])

    def test_applying_a_mutant_changes_only_the_named_file(self):
        before = self.snapshot()
        original = harness.apply_mutant(self.outputs, json.loads((self.case / "mutants.json").read_text())[0])
        after = self.snapshot()
        self.assertEqual(original.decode(), before["invite.ts"].decode())
        self.assertIn(b"ttlHours = 24", after.pop("invite.ts"))
        before.pop("invite.ts")
        self.assertEqual(before, after)

    def test_caught_survived_and_error_are_told_apart(self):
        before = self.snapshot()
        code, out = self.mutate([
            vitest(PASSING), vitest(CAUGHT, returncode=1), vitest(PASSING), vitest(NOT_LOADED, returncode=1)])
        self.assertEqual(code, "1 mutants gave an error: see mutation.json")
        self.assertIn("expiring-invite/with_skill: caught 1/3, survived: trim, error: check", out)
        report = json.loads((self.outputs.parent / "mutation.json").read_text())
        self.assertEqual([m["result"] for m in report["mutants"]], ["caught", "survived", "error"])
        self.assertEqual(report["mutants"][0]["failing_tests"], ["rejects a bad email"])
        self.assertEqual(before, self.snapshot())

    def test_a_timeout_counts_as_caught_and_is_named(self):
        code, out = self.mutate([vitest(PASSING), vitest(None, "timeout"), vitest(CAUGHT, returncode=1),
                                 vitest(CAUGHT, returncode=1)])
        self.assertIsNone(code)
        report = json.loads((self.outputs.parent / "mutation.json").read_text())
        self.assertEqual((report["mutants"][0]["result"], report["mutants"][0]["note"]), ("caught", "timeout"))
        self.assertIn("with_skill: caught 3/3, survived: none", out)

    def test_no_report_is_an_error(self):
        code, _ = self.mutate([vitest(PASSING), vitest(None, "vitest gave no report"), vitest(PASSING),
                               vitest(PASSING)])
        self.assertIn("1 mutants gave an error", code)

    def test_surviving_mutants_exit_with_zero_and_leave_grading_alone(self):
        grading = self.outputs.parent / "grading.json"
        grading.write_text('{"summary": {"pass_rate": 1}}')
        code, out = self.mutate([vitest(PASSING)] * 4)
        self.assertIsNone(code)
        self.assertIn("caught 0/3, survived: ttl, trim, check", out)
        self.assertEqual(grading.read_text(), '{"summary": {"pass_rate": 1}}')
        self.assertIn("with_skill: caught 0/3", out.splitlines()[-1])

    def test_tests_that_fail_on_the_correct_code_try_no_mutant(self):
        code, out = self.mutate([vitest(CAUGHT, returncode=1)])
        self.assertIsNone(code)
        self.assertIn("skipped: the tests fail on the correct code", out)

    def test_copies_are_removed_and_an_unknown_iteration_fails(self):
        self.mutate([vitest(PASSING)] * 4)
        self.assertFalse(harness.RUNS.exists())
        self.assertIn("does not exist", self.run_command("mutate", 9)[0])


if __name__ == "__main__":
    unittest.main()
