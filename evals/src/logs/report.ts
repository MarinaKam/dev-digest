/**
 * Old-versus-new tables of the log check, as terminal text and as Markdown. Pure: strings in,
 * strings out.
 */

import type { Counts, EvalLog, Row } from "./log.js";

const pct = (c?: Counts): string => (c?.total ? `${Math.round((c.passed / c.total) * 100)}% (${c.passed}/${c.total})` : "—");

const short = (text: string, max = 90): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Cases of the new log where at least one run failed. */
export const failingCases = (log: EvalLog): string[] =>
  Object.entries(log.cases)
    .filter(([, c]) => c.passed < c.runs)
    .map(([label, c]) => `${label} (${c.passed}/${c.runs})`);

export interface ArtifactTable {
  name: string;
  log: EvalLog;
  hadOld: boolean;
  rows: Row[];
  /** Why old and new are not one series, when they are not (shown instead of drops). */
  notOneSeries?: string;
}

const header = (t: ArtifactTable): string =>
  `${t.name}: ${t.log.model} / judge ${t.log.judge_model}, last run ${t.log.last_run}${t.hadOld ? "" : " (no old log)"}`;

export function renderText(t: ArtifactTable): string {
  const lines = [header(t)];
  if (t.notOneSeries) lines.push(`  NOT ONE SERIES: ${t.notOneSeries}`);
  for (const r of t.rows) {
    const flag = r.drop ? "  DROP" : "";
    const indent = r.kind === "case" ? "  " : "      ";
    lines.push(`${indent}${pct(r.old)} -> ${pct(r.next)}  ${short(r.label)}${flag}`);
  }
  const failing = failingCases(t.log);
  if (failing.length) lines.push(`  failed in the new log: ${failing.join("; ")}`);
  const misses = Object.entries(t.log.cases).filter(([, c]) => c.indicative_misses > 0);
  for (const [label, c] of misses) lines.push(`  indicative miss: ${label} (${c.indicative_misses}/${c.runs})`);
  return lines.join("\n");
}

export function renderMarkdown(t: ArtifactTable): string {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [
    `### ${t.name}`,
    "",
    `${t.log.model} / judge ${t.log.judge_model}, last run ${t.log.last_run}${t.hadOld ? "" : " (no old log)"}`,
    "",
    ...(t.notOneSeries ? [`**Not one series:** ${t.notOneSeries}`, ""] : []),
    "| | Old | New | |",
    "|---|---|---|---|",
  ];
  for (const r of t.rows) {
    const label = r.kind === "case" ? `**${cell(short(r.label))}**` : `&nbsp;&nbsp;${cell(short(r.label))}`;
    lines.push(`| ${label} | ${pct(r.old)} | ${pct(r.next)} | ${r.drop ? "drop" : ""} |`);
  }
  const failing = failingCases(t.log);
  if (failing.length) lines.push("", `Failed in the new log: ${failing.map(cell).join("; ")}`);
  return lines.join("\n");
}
