#!/usr/bin/env python3
"""Prepare, time and grade the unit-testing skill evals. See README.md for the workflow."""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

EVALS = Path(__file__).resolve().parent
SKILL = EVALS.parent
REPO = SKILL.parents[2]
WORKSPACE = SKILL.with_name(f"{SKILL.name}-workspace")
# Neutral location: a path with "unit-testing" or "without_skill" in it would hint at the answer.
RUNS = REPO / ".task-runs"
CAPTURES = WORKSPACE / "failures"
VITEST = REPO / "server/node_modules/.bin/vitest"
CONFIGS = ("with_skill", "without_skill")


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

def regex_check(settings, outputs):
    """Same rule as `type: regex` in `claude plugin eval`: a missing file fails, whatever `match` says."""
    path = outputs / settings["path"]
    if not path.exists():
        return False, f"{settings['path']} was not written"
    flags = sum(getattr(re, flag.upper()) for flag in settings.get("flags", ""))
    source = path.read_text()
    match = re.search(settings["pattern"], source, flags)
    line = source.count("\n", 0, match.end()) + 1 if match else None
    evidence = f"pattern found, match ends on line {line}" if match else "pattern not found"
    return bool(match) == (settings["match"] == "contains"), f"{evidence} (expected: {settings['match']})"


def tests_pass(outputs):
    run = subprocess.run([str(VITEST), "run", "--reporter=json"], cwd=outputs, capture_output=True, text=True)
    try:
        report = json.loads(run.stdout[run.stdout.index("{"):])
    except ValueError:
        return False, f"vitest gave no report: {(run.stderr or run.stdout).strip()[-300:]}"
    passed, total = report["numPassedTests"], report["numTotalTests"]
    return run.returncode == 0 and total > 0, f"vitest: {passed} of {total} tests passed, exit code {run.returncode}"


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
    for path in [*args.source, args.failed]:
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
    print(f"created {case_dir.relative_to(REPO)}\n{args.check}: {how}")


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


def grade(args):
    iteration = WORKSPACE / f"iteration-{args.iteration}"
    if not iteration.exists():
        sys.exit(f"{iteration} does not exist")
    for run_id, run in read_json(iteration / "runs.json", {}).items():
        if (RUNS / run_id).exists():
            (iteration / run["target"]).mkdir(parents=True, exist_ok=True)
            shutil.move(RUNS / run_id, iteration / run["target"] / "outputs")
    pending = 0
    for outputs in sorted(iteration.glob("*/*/outputs")) + sorted(iteration.glob("*/*/run-*/outputs")):
        name = outputs.parent.relative_to(iteration)
        ok, total, manual = grade_run(outputs.parent, name.parts[0])
        pending += manual
        print(f"{name}: {ok}/{total}" + (f", {manual} MANUAL" if manual else ""))
    if pending:
        sys.exit(f"{pending} checks need a manual verdict in grading.json; then run grade again")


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
    p.add_argument("--note", required=True, help="what went wrong and where it was seen")
    p.add_argument("--check", required=True, help="id of the new check")
    p.add_argument("--statement", required=True, help="what must be true of a good answer")
    p.add_argument("--pattern", help="regex; leave out for an LLM-judged check")
    p.add_argument("--match", choices=("contains", "not_contains"))
    p.add_argument("--flags", default="", choices=("", "i", "m", "s", "im", "is", "ms", "ims"))
    p.add_argument("--capture", help="capture folder to remove once the case exists")
    p.set_defaults(func=add_case)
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
