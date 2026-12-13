#!/usr/bin/env python3
"""Prepare, time and grade the unit-testing skill evals. See README.md for the workflow."""
import argparse
import contextlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections import namedtuple
from pathlib import Path

EVALS = Path(__file__).resolve().parent
SAMPLES = EVALS / "_samples"
SKILL = EVALS.parent
REPO = SKILL.parents[2]
WORKSPACE = SKILL.with_name(f"{SKILL.name}-workspace")
# Neutral location: a path with "unit-testing" or "without_skill" in it would hint at the answer.
RUNS = REPO / ".task-runs"
CAPTURES = WORKSPACE / "failures"
VITEST = REPO / "server/node_modules/.bin/vitest"
CONFIGS = ("with_skill", "without_skill")
MUTANT_TIMEOUT_SECONDS = 120


def body(path):
    """Text after the settings block of a prompt.md or a grader file."""
    return path.read_text().split("---", 2)[2].strip()


def read_grader(path):
    """(check id, settings, statement); the id is the file name without its number."""
    settings = dict(re.findall(r"^[ ]*(\w+):[ ]*(.+)$", path.read_text().split("---", 2)[1], flags=re.M))
    for key, value in settings.items():
        if value.startswith("'"):
            settings[key] = value[1:-1].replace("''", "'")
    return path.stem.split("-", 1)[1], settings, body(path)


def graders(case):
    return [read_grader(path) for path in sorted((EVALS / case / "graders").glob("*.md"))]


def pending_captures():
    return sorted(p.name for p in CAPTURES.glob("*") if p.is_dir())


def read_json(path, default=None):
    return json.loads(path.read_text()) if path.exists() else default


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


# ---------- checks ----------

def regex_passes(settings, source):
    flags = sum(getattr(re, flag.upper()) for flag in settings.get("flags", ""))
    match = re.search(settings["pattern"], source, flags)
    return bool(match) == (settings["match"] == "contains"), match


def regex_check(settings, outputs):
    """Same rule as `type: regex` in `claude plugin eval`: a missing file fails, whatever `match` says."""
    path = outputs / settings["path"]
    if not path.exists():
        return False, f"{settings['path']} was not written"
    source = path.read_text()
    passed, match = regex_passes(settings, source)
    line = source.count("\n", 0, match.end()) + 1 if match else None
    evidence = f"pattern found, match ends on line {line}" if match else "pattern not found"
    return passed, f"{evidence} (expected: {settings['match']})"


def samples(check):
    """[(good or bad, name, code)] of one check."""
    path = SAMPLES / f"{check}.txt"
    if not path.exists():
        return []
    parts = re.split(r"^//// (good|bad): (.+)\n", path.read_text(), flags=re.M)[1:]
    return list(zip(parts[0::3], parts[1::3], parts[2::3]))


# report: the parsed JSON report of vitest, or None when there is none (then `note` says why)
VitestResult = namedtuple("VitestResult", "report returncode note")


def run_vitest(outputs, timeout=None):
    """Run the tests in `outputs` once. A timeout gives no report and the note "timeout"."""
    try:
        run = subprocess.run([str(VITEST), "run", "--reporter=json"], cwd=outputs, capture_output=True,
                             text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return VitestResult(None, None, "timeout")
    try:
        return VitestResult(json.loads(run.stdout[run.stdout.index("{"):]), run.returncode, "")
    except ValueError:
        return VitestResult(None, run.returncode, f"vitest gave no report: {(run.stderr or run.stdout).strip()[-300:]}")


def suite_not_loaded(report):
    """A suite that failed without running a single test: broken import or syntax."""
    return report["numFailedTestSuites"] > 0 and any(
        r["status"] == "failed" and not r["assertionResults"] for r in report["testResults"])


def tests_pass(outputs):
    result = run_vitest(outputs)
    if result.report is None:
        return False, result.note
    passed, total = result.report["numPassedTests"], result.report["numTotalTests"]
    return result.returncode == 0 and total > 0, f"vitest: {passed} of {total} tests passed, exit code {result.returncode}"


# ---------- commands ----------

def agent_prompt(case, config, run_dir):
    first = (f"First read {SKILL}/SKILL.md and follow it. Do not read anything else under .claude/."
             if config == "with_skill" else "Do not use the Skill tool. Do not read anything under .claude/.")
    return (f"{first}\n\nTask: {body(EVALS / case / 'prompt.md')}\n\n"
            f"Work in {run_dir} . Create only the test file there; do not edit other files, do not look into "
            f"sibling directories of {run_dir.name}, do not use git and do not start subagents. To run the tests: "
            f"cd into that directory and run {VITEST} run . Finish with a two-sentence summary.")


def prepare(args):
    cases = args.case or sorted(p.parent.name for p in EVALS.glob("*/prompt.md"))
    unknown = [c for c in cases if not (EVALS / c / "prompt.md").exists()]
    if unknown:
        sys.exit(f"unknown case: {', '.join(unknown)}")
    iteration = WORKSPACE / f"iteration-{args.iteration}"
    if iteration.exists():
        sys.exit(f"{iteration} already exists: use the next number")
    if args.runs < 1:
        sys.exit("--runs must be at least 1")
    manifest = {}
    for case in cases:
        write_json(iteration / case / "eval_metadata.json", {
            "eval_name": case, "prompt": body(EVALS / case / "prompt.md"),
            "assertions": [text for _, _, text in graders(case)]})
        for n in range(1, args.runs + 1):
            for config in args.config or CONFIGS:
                run_id = f"i{args.iteration}-r{len(manifest) + 1}"
                run_dir = RUNS / run_id
                shutil.copytree(EVALS / case / "files", run_dir)
                shutil.copy(EVALS / "vitest.config.mjs", run_dir)
                target = f"{case}/{config}" + (f"/run-{n}" if args.runs > 1 else "")
                manifest[run_id] = {"target": target, "prompt": agent_prompt(case, config, run_dir)}
    write_json(iteration / "runs.json", manifest)
    for run_id, run in manifest.items():
        print(f"===== {run_id} -> {run['target']}\n{run['prompt']}\n")
    if pending_captures():
        print(f"captured failures without a case: {', '.join(pending_captures())}")


def require_capture(name):
    if name not in pending_captures():
        sys.exit(f"no such capture: {name}. Waiting: {', '.join(pending_captures()) or 'none'}")


def dismiss(args):
    """Drop a captured failure that does not need a case."""
    require_capture(args.capture)
    shutil.rmtree(CAPTURES / args.capture)
    print(f"dismissed {args.capture}")


def add_case(args):
    """Turn a real failure into a case. Writes nothing unless the new check fails on the failed answer."""
    case_dir = EVALS / args.name
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", args.name):
        sys.exit("case name: lowercase letters, digits and hyphens")
    if case_dir.exists():
        sys.exit(f"case already exists: {args.name}")
    if not re.fullmatch(r"[a-z][a-z0-9-]*", args.check):
        sys.exit("check id: lowercase letters, digits and hyphens")
    if bool(args.pattern) != bool(args.match):
        sys.exit("--pattern and --match go together; leave both out for an LLM-judged check")
    if args.pattern and not args.good:
        sys.exit("a regex needs --good: the failed test after the fix")
    for path in [*args.source, args.failed, *([args.good] if args.good else [])]:
        if not path.is_file():
            sys.exit(f"no such file: {path}")
    if args.capture:
        require_capture(args.capture)
    for path in args.source:
        if re.search(r"(?<!:)//|/\*", path.read_text()):
            sys.exit(f"{path} has comments: remove them, they can hint at the rules")
    test = args.failed.name
    if args.pattern:
        settings = {"path": test, "pattern": args.pattern, "flags": args.flags, "match": args.match}
        passed, evidence = regex_check(settings, args.failed.parent)
        if passed:
            sys.exit(f"the new check passes on the failed answer, so it does not catch this failure: {evidence}")
        if not regex_passes(settings, args.good.read_text())[0]:
            sys.exit("the new check fails on the good answer, so it would reject a correct test")
        pattern = args.pattern.replace("'", "''")
        header = (f"type: regex\nweight: 1\ntarget:\n  source: file\n  path: {test}\npattern: '{pattern}'\n"
                  + (f"flags: {args.flags}\n" if args.flags else "") + f"match: {args.match}")
    else:
        header = "type: llm\nfocus: trace\nweight: 1"
    for folder in ("files", "graders", "failure"):
        (case_dir / folder).mkdir(parents=True)
    for path in args.source:
        shutil.copy(path, case_dir / "files")
    shutil.copy(args.failed, case_dir / "failure")
    if args.pattern:
        with (SAMPLES / f"{args.check}.txt").open("a") as out:
            for kind, path in (("good", args.good), ("bad", args.failed)):
                out.write(f"//// {kind}: {args.name}\n{path.read_text().strip()}\n\n")
    write_json(case_dir / "mutants.json", [])
    (case_dir / "failure/note.md").write_text(args.note.strip() + "\n")
    (case_dir / "graders" / f"01-{args.check}.md").write_text(f"---\n{header}\n---\n\n{args.statement.strip()}\n")
    for n, path in enumerate(sorted((EVALS / "_common").glob("*.md")), 2):
        target = case_dir / "graders" / f"{n:02d}-{path.stem.split('-', 1)[1]}.md"
        target.write_text(path.read_text().replace("TEST_FILE", test))
    names = [path.name for path in args.source]
    (case_dir / "prompt.md").write_text(
        "---\ntags: [skill-creator, real-failure]\nmax_turns: 30\ntimeout_seconds: 900\n"
        "allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]\n---\n\n"
        f"Write unit tests for {names[0]} with vitest. Save them as {test} next to it and run them.\n\n"
        f"Input files: {', '.join(names)}\n")
    (case_dir / "case.yaml").write_text(
        f'schema_version: "1.1"\nname: {args.name}\nexpected_outcome: |\n  {" ".join(args.statement.split())}\n'
        "context:\n  scaffold_script: place-files.sh\n")
    place = case_dir / "place-files.sh"
    place.write_text('#!/usr/bin/env bash\nset -eu\ncp -R "$(dirname "$0")/files/." .\n')
    place.chmod(0o755)
    if args.capture:
        shutil.rmtree(CAPTURES / args.capture)
    how = "fails on the failed answer, as it must" if args.pattern else "needs a reader; not checked against the failed answer"
    print(f"created {case_dir.relative_to(REPO)}\n{args.check}: {how}\n"
          f"add mutants to {args.name}/mutants.json (README: Do the tests catch bugs?)")


def mutants(case):
    return read_json(EVALS / case / "mutants.json")


def apply_mutant(directory, mutant):
    """Write the broken file into `directory`; return the original bytes so the caller can restore them."""
    path = directory / mutant["file"]
    original = path.read_bytes()
    path.write_text(original.decode().replace(mutant["find"], mutant["replace"], 1))
    return original


def mutant_problems(case):
    where = f"{case}/mutants.json"
    items = mutants(case)
    if items is None:
        return [f"{where} is missing"]
    problems, names = [], set()
    for item in items:
        name = item["name"]
        if name in names:
            problems.append(f"{where}: {name}: name is not unique")
        names.add(name)
        source = EVALS / case / "files" / item["file"]
        if not source.is_file():
            problems.append(f"{where}: {name}: files/{item['file']} does not exist")
        elif (count := source.read_text().count(item["find"])) != 1:
            problems.append(f"{where}: {name}: find occurs {count} times in {item['file']}, it must occur once")
        if item["replace"] == item["find"]:
            problems.append(f"{where}: {name}: replace equals find")
    return problems


def selftest(_args):
    """Run every regex check against its good and bad samples. Calls no model."""
    files = sorted(EVALS.glob("*/graders/*.md")) + sorted((EVALS / "_common").glob("*.md"))
    problems, used, count = [], set(), 0
    for path in files:
        check, settings, _ = read_grader(path)
        if settings["type"] != "regex":
            continue
        used.add(check)
        known = samples(check)
        where = path.relative_to(EVALS)
        for kind in ("good", "bad"):
            if kind not in {k for k, _, _ in known}:
                problems.append(f"{where}: no {kind} sample in _samples/{check}.txt")
        for kind, name, code in known:
            count += 1
            if regex_passes(settings, code)[0] != (kind == "good"):
                verdict = "fails on a good" if kind == "good" else "passes on a bad"
                problems.append(f"{where}: {verdict} sample: {name}")
    for case in sorted(p.parent.name for p in EVALS.glob("*/prompt.md")):
        problems += mutant_problems(case)
    problems += [f"_samples/{p.name}: no check uses it" for p in sorted(SAMPLES.glob("*.txt")) if p.stem not in used]
    for failure in sorted(EVALS.glob("*/failure/*.test.ts*")):
        case = failure.parents[1].name
        regexes = [s for _, s, _ in graders(case) if s["type"] == "regex"]
        if regexes and all(regex_check({**s, "path": failure.name}, failure.parent)[0] for s in regexes):
            problems.append(f"{case}: no regex check fails on failure/{failure.name}")
    if problems:
        sys.exit("\n".join(problems) + f"\n{len(problems)} problems")
    print(f"ok: {len(used)} regex checks, {count} verdicts on samples, mutants.json of every case")


def timing(args):
    iteration = WORKSPACE / f"iteration-{args.iteration}"
    run = read_json(iteration / "runs.json", {}).get(args.run_id)
    if not run:
        sys.exit(f"unknown run: {args.run_id}")
    write_json(iteration / run["target"] / "timing.json", {
        "total_tokens": args.tokens, "duration_ms": args.duration_ms,
        "total_duration_seconds": round(args.duration_ms / 1000, 1)})


def grade_run(run_dir, case):
    outputs = run_dir / "outputs"
    previous = {e["text"]: e for e in read_json(run_dir / "grading.json", {}).get("expectations", [])}
    results = []
    for check, settings, text in graders(case):
        if check == "tests-pass":
            passed, evidence = tests_pass(outputs)
        elif settings["type"] == "regex":
            passed, evidence = regex_check(settings, outputs)
        else:
            old = previous.get(text, {})
            passed = old.get("passed")
            evidence = old["evidence"] if passed is not None else f"MANUAL ({check}): set passed and evidence"
        results.append({"text": text, "passed": passed, "evidence": evidence})
    graded = [r for r in results if r["passed"] is not None]
    ok = sum(r["passed"] for r in graded)
    time = read_json(run_dir / "timing.json", {})
    write_json(run_dir / "grading.json", {
        "expectations": results,
        "summary": {"passed": ok, "failed": len(graded) - ok, "total": len(graded),
                    "pass_rate": round(ok / len(graded), 2) if graded else 0},
        "timing": {"total_duration_seconds": time.get("total_duration_seconds", 0)}})
    return ok, len(graded), len(results) - len(graded)


def run_outputs(iteration):
    return sorted(iteration.glob("*/*/outputs")) + sorted(iteration.glob("*/*/run-*/outputs"))


def grade(args):
    iteration = WORKSPACE / f"iteration-{args.iteration}"
    if not iteration.exists():
        sys.exit(f"{iteration} does not exist")
    for run_id, run in read_json(iteration / "runs.json", {}).items():
        if (RUNS / run_id).exists():
            (iteration / run["target"]).mkdir(parents=True, exist_ok=True)
            shutil.move(RUNS / run_id, iteration / run["target"] / "outputs")
    pending = 0
    for outputs in run_outputs(iteration):
        name = outputs.parent.relative_to(iteration)
        ok, total, manual = grade_run(outputs.parent, name.parts[0])
        pending += manual
        print(f"{name}: {ok}/{total}" + (f", {manual} MANUAL" if manual else ""))
    if pending:
        sys.exit(f"{pending} checks need a manual verdict in grading.json; then run grade again")


def judge_mutant(result):
    """(caught | survived | error, note, up to 3 names of failing tests)"""
    report = result.report
    if result.note == "timeout":
        return "caught", "timeout", []
    if report is None:
        return "error", result.note, []
    if suite_not_loaded(report):
        return "error", "the suite did not load", []
    failing = [t.get("fullName") or t.get("title", "?") for r in report["testResults"]
               for t in r["assertionResults"] if t["status"] == "failed"]
    if report["numFailedTests"] > 0:
        return "caught", "", failing[:3]
    if result.returncode != 0 or report["numTotalTests"] == 0:
        return "error", f"no failing test, exit code {result.returncode}", []
    return "survived", "", []


def try_mutants(copy, case):
    """Run the tests of `copy` against every mutant of `case`; the copy is back to normal afterwards."""
    results = []
    for mutant in mutants(case):
        if not (copy / mutant["file"]).is_file():
            results.append({"name": mutant["name"], "result": "error", "note": f"{mutant['file']} is not in outputs"})
            continue
        original = apply_mutant(copy, mutant)
        try:
            verdict, note, failing = judge_mutant(run_vitest(copy, MUTANT_TIMEOUT_SECONDS))
        finally:
            (copy / mutant["file"]).write_bytes(original)
        results.append({"name": mutant["name"], "result": verdict, **({"note": note} if note else {}),
                        "failing_tests": failing})
    return results


def mutate_run(outputs, case):
    """The mutation report of one run. Works on a copy under RUNS and removes it."""
    RUNS.mkdir(exist_ok=True)
    copy = Path(tempfile.mkdtemp(prefix="mutate-", dir=RUNS)) / "outputs"
    try:
        shutil.copytree(outputs, copy)
        baseline = run_vitest(copy, MUTANT_TIMEOUT_SECONDS)
        report = baseline.report
        if (report is None or baseline.returncode != 0 or report["numFailedTests"] > 0
                or report["numTotalTests"] == 0 or suite_not_loaded(report)):
            return {"skipped": "the tests fail on the correct code"}
        return {"mutants": try_mutants(copy, case)}
    finally:
        shutil.rmtree(copy.parent, ignore_errors=True)


def mutation_line(name, report):
    if "skipped" in report:
        return f"{name}: skipped: {report['skipped']}"
    items = report["mutants"]
    named = lambda kind: ", ".join(m["name"] for m in items if m["result"] == kind) or "none"
    caught = sum(m["result"] == "caught" for m in items)
    errors = f", error: {named('error')}" if any(m["result"] == "error" for m in items) else ""
    return f"{name}: caught {caught}/{len(items)}, survived: {named('survived')}{errors}"


def mutate(args):
    """Run the saved tests against broken copies of the source. Measures; changes no grade."""
    iteration = WORKSPACE / f"iteration-{args.iteration}"
    if not iteration.exists():
        sys.exit(f"{iteration} does not exist")
    totals, errors = {}, 0
    try:
        for outputs in run_outputs(iteration):
            name = outputs.parent.relative_to(iteration)
            if mutants(name.parts[0]) is None:
                sys.exit(f"{name.parts[0]}/mutants.json is missing")
            report = mutate_run(outputs, name.parts[0])
            write_json(outputs.parent / "mutation.json", report)
            print(mutation_line(name, report))
            caught, total = totals.get(name.parts[1], (0, 0))
            items = report.get("mutants", [])
            errors += sum(m["result"] == "error" for m in items)
            totals[name.parts[1]] = (caught + sum(m["result"] == "caught" for m in items), total + len(items))
    finally:
        with contextlib.suppress(OSError):
            RUNS.rmdir()
    for config, (caught, total) in sorted(totals.items()):
        print(f"{config}: caught {caught}/{total}")
    if errors:
        sys.exit(f"{errors} mutants gave an error: see mutation.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    p = commands.add_parser("prepare", help="create run directories and print one agent prompt per run")
    p.add_argument("iteration", type=int)
    p.add_argument("--runs", type=int, default=1, help="runs per case and configuration")
    p.add_argument("--case", action="append", help="only this case; can be repeated")
    p.add_argument("--config", action="append", choices=CONFIGS, help="only this configuration")
    p.set_defaults(func=prepare)
    p = commands.add_parser("add-case", help="create a case from a real failure")
    p.add_argument("name")
    p.add_argument("--source", type=Path, nargs="+", required=True, help="fixture files, the one under test first")
    p.add_argument("--failed", type=Path, required=True, help="the test file the model wrote wrong")
    p.add_argument("--good", type=Path, help="the same test after the fix; required with --pattern")
    p.add_argument("--note", required=True, help="what went wrong and where it was seen")
    p.add_argument("--check", required=True, help="id of the new check")
    p.add_argument("--statement", required=True, help="what must be true of a good answer")
    p.add_argument("--pattern", help="regex; leave out for an LLM-judged check")
    p.add_argument("--match", choices=("contains", "not_contains"))
    p.add_argument("--flags", default="", choices=("", "i", "m", "s", "im", "is", "ms", "ims"))
    p.add_argument("--capture", help="capture folder to remove once the case exists")
    p.set_defaults(func=add_case)
    p = commands.add_parser("selftest", help="test the regex checks on good and bad samples; calls no model")
    p.set_defaults(func=selftest)
    p = commands.add_parser("mutate", help="run the saved tests against broken copies of the source; calls no model")
    p.add_argument("iteration", type=int)
    p.set_defaults(func=mutate)
    p = commands.add_parser("dismiss", help="drop a captured failure that does not need a case")
    p.add_argument("capture")
    p.set_defaults(func=dismiss)
    p = commands.add_parser("timing", help="save tokens and duration of a finished run")
    p.add_argument("iteration", type=int)
    p.add_argument("run_id")
    p.add_argument("tokens", type=int)
    p.add_argument("duration_ms", type=int)
    p.set_defaults(func=timing)
    p = commands.add_parser("grade", help="collect finished runs and grade them; safe to repeat")
    p.add_argument("iteration", type=int)
    p.set_defaults(func=grade)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
