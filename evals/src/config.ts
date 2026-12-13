/**
 * All tunables in one place. No logic here — just the knobs the rest of the package reads.
 * Nothing in this module imports from another src module (it is the bottom of the dependency
 * graph): config knows nothing of runtime, scoring, or the SDK.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Repository root (src/ -> evals/ -> repo), only for the absolute deny rules below. Node built-ins only.
const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// --- Models -----------------------------------------------------------------
// Both are cheap by default, because CI runs a weak model too. Set EVAL_JUDGE_MODEL to a stronger family
// for a second opinion on a close result.
export const EVAL_MODEL = process.env.EVAL_MODEL ?? "claude-haiku-4-5";
export const EVAL_JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? "claude-haiku-4-5";
export const MAX_TURNS = Number(process.env.EVAL_MAX_TURNS ?? "8");

// --- Configuration tag ------------------------------------------------------
// "candidate" = artifact injected (normal). "baseline" = no artifact (benchmark lift baseline).
export const EVAL_CONFIG = process.env.EVAL_CONFIG ?? "candidate";
export const IS_BASELINE = EVAL_CONFIG === "baseline";

// --- Scoring / statistics thresholds ---------------------------------------
export const DEFAULT_THRESHOLD = 0.6; // judge score gate for a quality case
export const FLAKY_LOW = 0.2; // pass rate strictly inside (20%, 80%) is "flaky"
export const FLAKY_HIGH = 0.8;
export const COST_REGRESSION_RATIO = 1.25; // candidate mean tokens > 125% of baseline

// --- Tool allow-lists -------------------------------------------------------
// Subagent-spawning tool name varies by harness; count both.
export const SPAWN_TOOLS = new Set(["Task", "Agent"]);
// workflowTask runs against the LIVE repo — keep this read-only. Enforced by
// permissionMode "dontAsk" (only allowedTools run) plus DISALLOWED_TOOLS below.
export const WORKFLOW_ALLOWED_TOOLS = ["Read", "Grep", "Glob", "Task", "Agent", "Skill"];
// Never available to a model under test, whatever a case or agent definition asks for.
export const DISALLOWED_TOOLS = ["Bash", "Write", "Edit", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch"] as const;
// Places with keys the session must not read: it runs as the user, so without these a prompt
// could pull them into its output.
// `//**` is the file system root: a plain `**` covers only the session's own folder.
//
// Also the expected answers: the eval cases, graders and fixtures (`evals/**`) and the Skill Creator
// material of a skill (`.claude/skills/*/evals/**`, `.claude/skills/*-workspace/**`) hold what a
// good answer looks like, so a model under test must not read them. They are written as `//` plus
// the absolute path of this repository, so they hold whatever the session's folder is. SKILL.md and
// references/ stay readable. Whole `evals/` is denied (README, INSIGHTS too): no case reads them.
// NOTE: Claude Code applies a Read rule to Grep and Glob only on a best-effort basis (its docs); this
// is not tested here, it needs a model session. The allow-lists of the cases decide whether the
// tools exist at all.
export const DENIED_READS = [
  `/${REPO}/evals/**`,
  `/${REPO}/.claude/skills/*/evals/**`,
  `/${REPO}/.claude/skills/*-workspace/**`,
  "//**/.env",
  "//**/.env.*",
  "~/.devdigest/**",
  "~/.ssh/**",
  "~/.aws/**",
  "~/.config/**",
  "~/.docker/**",
  "~/.kube/**",
  "~/.claude/.credentials.json",
  "~/.claude.json",
  "~/.git-credentials",
  "~/.netrc",
  "~/.npmrc",
].map((path) => `Read(${path})`);

// --- Output verbosity -------------------------------------------------------
// Set EVAL_QUIET to suppress per-run trace/verdict spam during multi-run aggregation.
export const QUIET = Boolean(process.env.EVAL_QUIET);
