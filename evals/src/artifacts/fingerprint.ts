/**
 * A fingerprint says WHICH text a run measured: a sha256 over what the model gets plus the case
 * files. A run is "current" only while the fingerprint of the artifact on disk still equals the
 * one stored in its record, so any later edit of the artifact or of its cases makes the run stale.
 *
 * Same hash on macOS and Linux and in any checkout path: the hash sees only relative POSIX paths
 * and bytes, files are sorted by code unit, and OS junk files are skipped.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { skillContent } from "./load.js";
import { REPO_ROOT } from "./paths.js";

export type Tier = "skills" | "agents" | "workflow";

const JUNK = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
const isJunk = (name: string) => JUNK.has(name) || name.startsWith("._");

/** Relative POSIX paths of every regular file under `dir` (sorted by code unit), junk skipped. */
export function listFiles(dir: string, prefix = ""): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (isJunk(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(join(dir, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** One length-prefixed part, so no content can imitate the boundary of the next one. */
function addPart(hash: ReturnType<typeof createHash>, label: string, body: Buffer): void {
  hash.update(`${label}\0${body.length}\0`);
  hash.update(body);
  hash.update("\0");
}

/**
 * skills: skillContent() + evals/skills/<name>/**; agents: .claude/agents/<name>.md +
 * evals/agents/<name>/**; workflow: root AGENTS.md + evals/workflow/**. `artifact` is ignored for
 * the workflow tier (every workflow eval file is measured against the same harness text).
 */
export function artifactFingerprint(tier: Tier, artifact: string, repoRoot = REPO_ROOT): string {
  const hash = createHash("sha256");
  let caseDir: string;
  if (tier === "skills") {
    addPart(hash, "skill", Buffer.from(skillContent(artifact, join(repoRoot, ".claude", "skills"))));
    caseDir = join(repoRoot, "evals", "skills", artifact);
  } else if (tier === "agents") {
    addPart(hash, "agent", readFileSync(join(repoRoot, ".claude", "agents", `${artifact}.md`)));
    caseDir = join(repoRoot, "evals", "agents", artifact);
  } else {
    addPart(hash, "workflow", readFileSync(join(repoRoot, "AGENTS.md")));
    caseDir = join(repoRoot, "evals", "workflow");
  }
  for (const rel of listFiles(caseDir)) addPart(hash, `case:${rel}`, readFileSync(join(caseDir, rel)));
  return hash.digest("hex");
}
